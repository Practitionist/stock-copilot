import { answerSchema, type Answer, type MessageContent } from '../../../contracts/copilot.ts';
import type { Citation } from '../../../contracts/common.ts';
import type { ThesisInput } from '../../../contracts/thesis.ts';
import { LIMITS } from '../config.ts';
import { buildFactsOnly } from '../evidence/facts-only.ts';
import type { AuditEvidence } from '../evidence/ledger.ts';
import { FACTS_FOLLOW_UPS, REFRAME_FOLLOW_UPS } from '../policy/gate.ts';
import { FACTS_REFRAME_NOTE, LENDER_NOTE, NO_ADVICE_NOTE, REFRAME_NOTE, WHAT_IF_NOTE } from '../policy/notes.ts';
import { ANSWER_FORMAT, REPAIR, SYSTEM } from '../prompts/index.ts';
import type { PromptRef } from '../runtime/port.ts';
import type { AiDeps } from '../types.ts';
import { GROUNDING_VALIDATOR_VERSION } from '../validation/grounding.ts';
import { companyFinder } from '../validation/binding.ts';
import { parseComparison } from '../validation/comparison.ts';
import { NEUTRAL_HEADLINE, cleanUncited, describeIssues, trimAnswer, validateAnswer, type AnswerValidation, type EvidenceIndex } from '../validation/answer.ts';
import { tidyDraft } from '../validation/tidy.ts';
import { planMemo, runDeep, type Plan } from './deep.ts';
import { runQuick } from './quick.ts';
import { CopilotSession, type CopilotInput } from './session.ts';

type AskedBy = 'rules' | 'model' | null;
export type AnswerOutcome = Extract<MessageContent, { type: 'answer' }>['outcome'];
export interface ValidationRecord { outcome: AnswerOutcome; validatorVersion: string; firstPass: boolean; repaired: boolean; removedBlocks: number; /** Who saw that the question asks for advice. */ advice?: AskedBy; issues: { where: string; kind: string; detail: string }[]; reason: string | null }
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

/** What our own code says beside an answer, because the checker rightly refuses it from a model. */
function ownNotes(answer: Answer, { input, ledger }: CopilotSession): string[] {
  const about = (key: string, ids: Iterable<string>) => [...ids].some((id) => ledger.facts.get(id)?.metricKeys?.includes(key));
  const cited = usesOf(answer).flatMap((u) => u.citationIds);
  const deposits = about('x:deposits', ledger.facts.keys()) && (about('x:deposits', cited) || about('x:debt', cited));
  return [...(input.board?.whatIf ? [WHAT_IF_NOTE] : []), ...(deposits ? [LENDER_NOTE] : []), ...ledger.cautionsFor(cited)];
}
/** `asked`: who noticed that advice was asked for. Only the gate's own cases were written as two sides, so only they are called that. */
function finalise(answer: Answer, session: CopilotSession, asked: AskedBy): Answer {
  const { question } = session.input;
  const clean = cleanUncited(answer, session.ledger, question);
  const noted = { ...clean, gaps: [...ownNotes(clean, session), ...clean.gaps] };
  if (!asked) return noted;
  // "Which one would you buy?" "Infosys had the higher ROCE." True, and still a pick.
  const companiesIn = companyFinder(session.ledger.companies.values());
  const compared = new Set(usesOf(noted).flatMap((u) => u.citationIds).flatMap((id) => [session.ledger.facts.get(id)?.company?.id ?? [], ...(session.ledger.passages.get(id)?.companyIds ?? [])].flat())).size > 1;
  const picks = parseComparison(noted.headline, companiesIn) !== null || (compared && new Set(companiesIn(noted.headline).map((c) => c.id)).size === 1);
  return withReframe(picks ? { ...noted, headline: NEUTRAL_HEADLINE, headlineCitationIds: [] } : noted, asked === 'rules' ? REFRAME_NOTE : NO_ADVICE_NOTE);
}
/** "10 saal ka dikhao": the board was changed and there is nothing to say about a figure. The reply is what the board did, in our words, and free like any plain order. */
function boardOnly(draft: Answer, session: CopilotSession): CopilotOutcome {
  const { change } = session.input.board!;
  const { gaps } = cleanUncited({ ...draft, headline: '', headlineCitationIds: [], sections: [] }, session.ledger, session.input.question);
  return {
    answer: { headline: `${change!.changes.join('. ')}.`, headlineCitationIds: [], sections: [], gaps: [...(session.input.board!.whatIf ? [WHAT_IF_NOTE] : []), ...gaps], followUps: [] },
    citations: [], outcome: 'BOARD_EDIT', chargeable: false, cancelled: false, modelId: session.modelId, prompts: [...session.promptRefs.values()], usage: session.usage,
    validation: { outcome: 'BOARD_EDIT', validatorVersion: GROUNDING_VALIDATOR_VERSION, firstPass: true, repaired: false, removedBlocks: 0, issues: [], reason: null }, evidence: session.ledger.toAudit(), thesisDraft: null,
  };
}

/** Facts and passages chosen by rules. Used when AI is off, over budget, failing, or could not support its answer. */
export async function factsOnly(input: CopilotInput, deps: AiDeps, reason: { code: string; text: string }, session?: CopilotSession): Promise<CopilotOutcome> {
  // "And its margin?" names nobody. The model had looked somebody up, or the board shows who it is about.
  const looked = session ? [...new Set([...session.ledger.facts.values()].flatMap((f) => (f.company ? [f.company.id] : [])))] : [];
  const aside = looked.length ? (await Promise.all(looked.map((id) => deps.market.getInstrument(id)))).filter((i) => i !== null) : input.board?.onBoard ?? [];
  const { answer, ledger } = await buildFactsOnly({ aside, question: input.question, userId: input.userId, instruments: input.instruments, reason: reason.text, allowEmbedding: input.allowEmbedding, advice: input.reframe }, deps);
  // Written entirely by code, so it skips the clean-up meant for model text.
  // A what-if that the model put on the board stays there, so what it is gets said here too.
  if (input.board?.whatIf) answer.gaps.splice(1, 0, WHAT_IF_NOTE);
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
export async function runCopilot(asked: CopilotInput, deps: AiDeps): Promise<CopilotOutcome> {
  let input = asked;
  const session = new CopilotSession(input, deps);
  const { ledger } = session;
  const { answer: written, failure, asksForAdvice } = await (input.depth === 'deep' ? runDeep(session) : runQuick(session));
  if (input.signal.aborted) return cancelled(session);
  if (!written) return factsOnly(input, deps, { code: `ai_${failure ?? 'failed'}`, text: 'The AI could not finish this answer, so here are the figures and passages we found. It did not use your allowance.' }, session);

  const advice: AskedBy = asked.reframe ? 'rules' : asksForAdvice ? 'model' : null;
  input = { ...asked, reframe: advice !== null };
  const drawn = Boolean(input.board?.saves), tidy = (a: Answer) => tidyDraft(a, { drawn });
  const draft = tidy(written);
  if (!draft.sections.length) {
    // Nothing in it could be checked, so a second try would only cost money.
    if (drawn && input.depth === 'quick' && !input.reframe) return boardOnly(draft, session);
    return factsOnly(input, deps, { code: 'nothing_to_support', text: 'The AI found nothing in our sources that answers this, so here are the figures and passages we have. It did not use your allowance.' }, session);
  }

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
      const again = tidy(fixed.output), second = validateAnswer(again, ledger);
      // A repair that is worse than the draft is thrown away.
      if (second.ok || trimAnswer(again, ledger).kept >= trimAnswer(draft, ledger).kept) { answer = again; last = second; }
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
  const final = finalise(trimmed.answer, session, advice);
  if (deps.adviceCheck && !(await isFreeOfAdvice(session, final))) {
    if (input.signal.aborted) return cancelled(session);
    // No verdict counts as a bad verdict: an answer nobody could check is not shown.
    return factsOnly(input, deps, { code: 'advice_check', text: 'Our last check could not confirm that the AI’s answer was free of investment advice, so here are the figures and passages instead. It did not use your allowance.' }, session);
  }
  return {
    answer: final, citations: ledger.citations(usesOf(final)), outcome, cancelled: false, chargeable: trimmed.kept * 2 >= original && saysSomething(final, ledger),
    modelId: session.modelId, prompts: [...session.promptRefs.values()], usage: session.usage,
    validation: { outcome, validatorVersion: last.validatorVersion, firstPass: first.ok, repaired: !first.ok, removedBlocks: trimmed.removed, advice, issues, reason: null },
    evidence: ledger.toAudit(), thesisDraft: session.draft.thesis,
  };
}

/** An answer that only says what we lack is not worth an allowance. */
const saysSomething = (a: Answer, evidence: EvidenceIndex) => usesOf(a).some((u) => u.citationIds.some((id) => evidence.passages.has(id) || (evidence.facts.get(id)?.value ?? null) !== null));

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
