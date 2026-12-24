import { answerSchema, type Answer, type MessageContent } from '../../../contracts/copilot.ts';
import type { Citation } from '../../../contracts/common.ts';
import type { ThesisInput } from '../../../contracts/thesis.ts';
import { LIMITS } from '../config.ts';
import { buildFactsOnly } from '../evidence/facts-only.ts';
import type { AuditEvidence } from '../evidence/ledger.ts';
import { FACTS_FOLLOW_UPS, REFRAME_FOLLOW_UPS } from '../policy/gate.ts';
import { FACTS_REFRAME_NOTE, NO_ADVICE_NOTE, REFRAME_NOTE } from '../policy/notes.ts';
import { ANSWER_FORMAT, REPAIR, SYSTEM } from '../prompts/index.ts';
import type { PromptRef } from '../runtime/port.ts';
import type { AiDeps } from '../types.ts';
import { cleanUncited, describeIssues, trimAnswer, validateAnswer, type AnswerValidation, type EvidenceIndex } from '../validation/answer.ts';
import { planMemo, runDeep, type Plan } from './deep.ts';
import { runQuick } from './quick.ts';
import { CopilotSession, type CopilotInput } from './session.ts';

export type AnswerOutcome = Extract<MessageContent, { type: 'answer' }>['outcome'];
export interface ValidationRecord { outcome: AnswerOutcome; validatorVersion: string; firstPass: boolean; repaired: boolean; removedBlocks: number; issues: { where: string; kind: string; detail: string }[]; reason: string | null }
export interface CopilotOutcome {
  answer: Answer; citations: Citation[]; outcome: AnswerOutcome;
  /** False when the reader did not get what they paid for: facts only, or most of the answer removed. */
  chargeable: boolean;
  cancelled: boolean;
  modelId: string | null; prompts: PromptRef[]; usage: { inputTokens: number; outputTokens: number; costMicroUsd: number };
  validation: ValidationRecord; evidence: AuditEvidence; thesisDraft: ThesisInput | null;
}

export const usesOf = (a: Answer) => [{ text: a.headline, citationIds: a.headlineCitationIds }, ...a.sections.flatMap((s) => s.blocks)];
const countBlocks = (a: Answer) => a.sections.reduce((n, s) => n + s.blocks.length, 0);
const summarise = (v: AnswerValidation) => v.issues.slice(0, 20).map(({ where, kind, detail }) => ({ where, kind, detail }));

const withReframe = (a: Answer, note = REFRAME_NOTE, followUps = REFRAME_FOLLOW_UPS): Answer => ({ ...a, gaps: [note, ...a.gaps], followUps: [...followUps, ...a.followUps].slice(0, 4) });

function finalise(answer: Answer, evidence: EvidenceIndex, { reframe, question }: Pick<CopilotInput, 'reframe' | 'question'>): Answer {
  const clean = cleanUncited(answer, evidence, question);
  return reframe ? withReframe(clean) : clean;
}

/** Facts and passages chosen by rules. Used when AI is off, over budget, failing, or could not support its answer. */
export async function factsOnly(input: CopilotInput, deps: AiDeps, reason: { code: string; text: string }, session?: CopilotSession): Promise<CopilotOutcome> {
  const { answer, ledger } = await buildFactsOnly({ question: input.question, userId: input.userId, instruments: input.instruments, reason: reason.text, allowEmbedding: input.allowEmbedding, advice: input.reframe }, deps);
  // Written entirely by code, so it skips the clean-up meant for model text.
  const final = input.reframe ? withReframe(answer, answer.sections.some((s) => s.title.startsWith('Went ')) ? FACTS_REFRAME_NOTE : NO_ADVICE_NOTE, FACTS_FOLLOW_UPS) : answer;
  return {
    answer: final, citations: ledger.citations(usesOf(final)), outcome: 'FACTS_ONLY', chargeable: false, cancelled: false,
    modelId: session?.modelId ?? null, prompts: [...(session?.promptRefs.values() ?? [])], usage: session?.usage ?? { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
    validation: { outcome: 'FACTS_ONLY', validatorVersion: validateAnswer(final, ledger).validatorVersion, firstPass: false, repaired: false, removedBlocks: 0, issues: [], reason: reason.code },
    evidence: ledger.toAudit(), thesisDraft: null,
  };
}

export type PlanOutcome = { plan: Plan | null; /** Null plan: the run was stopped. */ } & Pick<CopilotOutcome, 'modelId' | 'prompts' | 'usage'>;
/** The plan of a full report and nothing more: no tools, no evidence, no charge. */
export async function runPlanner(input: CopilotInput, deps: AiDeps): Promise<PlanOutcome> {
  const session = new CopilotSession(input, deps);
  const plan = await planMemo(session);
  return { plan, modelId: session.modelId, prompts: [...session.promptRefs.values()], usage: session.usage };
}

/** The agent loop of the plan: draft, check, repair once, then remove what still fails. Touches no database. */
export async function runCopilot(input: CopilotInput, deps: AiDeps): Promise<CopilotOutcome> {
  const session = new CopilotSession(input, deps);
  const { ledger } = session;
  const { answer: draft, failure } = await (input.depth === 'deep' ? runDeep(session) : runQuick(session));
  if (input.signal.aborted) return cancelled(session);
  if (!draft) return factsOnly(input, deps, { code: `ai_${failure ?? 'failed'}`, text: 'The AI could not finish this answer, so here are the figures and passages we found. It did not use your allowance.' }, session);

  input.onProgress('checking', 'Checking every number and source');
  const first = validateAnswer(draft, ledger);
  let answer = draft;
  let last = first;
  if (!first.ok) {
    input.onProgress('repairing', 'Fixing parts that did not match their source');
    const fixed = await session.call('repair', [SYSTEM, REPAIR, ANSWER_FORMAT], [
      session.brief(), `DRAFT\n${JSON.stringify(draft)}`, `REJECTED\n${describeIssues(first)}`, ledger.render(),
    ].join('\n\n'), answerSchema, LIMITS.repair);
    if (input.signal.aborted) return cancelled(session);
    if (fixed.output) {
      const second = validateAnswer(fixed.output, ledger);
      // A repair that is worse than the draft is thrown away.
      if (second.ok || trimAnswer(fixed.output, ledger).kept >= trimAnswer(draft, ledger).kept) { answer = fixed.output; last = second; }
    }
  }
  const trimmed = trimAnswer(answer, ledger);
  const issues = [...summarise(first), ...(last === first ? [] : summarise(last))].slice(0, 30);
  if (trimmed.kept === 0) {
    const fallback = await factsOnly(input, deps, { code: 'nothing_supported', text: 'We could not support the AI’s answer from the sources, so here are the figures and passages instead. It did not use your allowance.' }, session);
    return { ...fallback, validation: { ...fallback.validation, issues, removedBlocks: trimmed.removed, repaired: true } };
  }
  const original = Math.max(countBlocks(draft), countBlocks(answer));
  const outcome = last.ok ? 'VERIFIED' : 'TRIMMED';
  const final = finalise(trimmed.answer, ledger, input);
  if (deps.adviceCheck && !(await isFreeOfAdvice(session, final))) {
    if (input.signal.aborted) return cancelled(session);
    // No verdict counts as a bad verdict: an answer nobody could check is not shown.
    return factsOnly(input, deps, { code: 'advice_check', text: 'Our last check could not confirm that the AI’s answer was free of investment advice, so here are the figures and passages instead. It did not use your allowance.' }, session);
  }
  return {
    answer: final, citations: ledger.citations(usesOf(final)), outcome, cancelled: false, chargeable: trimmed.kept * 2 >= original,
    modelId: session.modelId, prompts: [...session.promptRefs.values()], usage: session.usage,
    validation: { outcome, validatorVersion: last.validatorVersion, firstPass: first.ok, repaired: !first.ok, removedBlocks: trimmed.removed, issues, reason: null },
    evidence: ledger.toAudit(), thesisDraft: session.draft.thesis,
  };
}

async function isFreeOfAdvice(session: CopilotSession, answer: Answer): Promise<boolean> {
  // Our own notes say "buy, sell or hold" and would confuse the reader model.
  const text = [answer.headline, ...answer.sections.flatMap((s) => [s.title, ...s.blocks.map((b) => b.text)]), ...answer.followUps.filter((f) => !REFRAME_FOLLOW_UPS.includes(f))].join('\n');
  return session.freeOfAdvice(text);
}

async function cancelled(session: CopilotSession): Promise<CopilotOutcome> {
  const empty: Answer = { headline: '', headlineCitationIds: [], sections: [], gaps: [], followUps: [] };
  return {
    answer: empty, citations: [], outcome: 'FACTS_ONLY', chargeable: false, cancelled: true, modelId: session.modelId, prompts: [...session.promptRefs.values()], usage: session.usage,
    validation: { outcome: 'FACTS_ONLY', validatorVersion: '', firstPass: false, repaired: false, removedBlocks: 0, issues: [], reason: 'cancelled' }, evidence: session.ledger.toAudit(), thesisDraft: null,
  };
}
