import { answerSchema, type Answer, type MessageContent } from '../../../contracts/copilot.ts';
import type { Citation } from '../../../contracts/common.ts';
import type { ThesisInput } from '../../../contracts/thesis.ts';
import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { LIMITS } from '../config.ts';
import { buildFactsOnly } from '../evidence/facts-only.ts';
import type { AuditEvidence } from '../evidence/ledger.ts';
import { FACTS_FOLLOW_UPS, REFRAME_FOLLOW_UPS } from '../policy/gate.ts';
import { ACCOUNTS_NOTE, FACTS_REFRAME_NOTE, LENDER_NOTE, NO_ADVICE_NOTE, REFRAME_NOTE, WHAT_IF_NOTE } from '../policy/notes.ts';
import { ANSWER_FORMAT, REPAIR, SYSTEM } from '../prompts/index.ts';
import type { PromptRef } from '../runtime/port.ts';
import type { AiDeps } from '../types.ts';
import { GROUNDING_VALIDATOR_VERSION } from '../validation/grounding.ts';
import { companyFinder } from '../validation/binding.ts';
import { sentencesOf } from '../validation/sentences.ts';
import { parseComparison } from '../validation/comparison.ts';
import { blockKey, NEUTRAL_HEADLINE, cleanUncited, describeIssues, trimAnswer, validateAnswer, type AnswerValidation, type EvidenceIndex } from '../validation/answer.ts';
import { withoutDefinitions, withoutDenial } from '../validation/explain.ts';
import { leadWithNewest, movedToGaps, SAYS_MISSING, settle } from '../validation/settle.ts';
import { findTerms } from '../validation/terms.ts';
import { tidyDraft } from '../validation/tidy.ts';
import { addMetrics } from '../tools/market-tools.ts';
import { marginNotes } from './many.ts';
import { planMemo, runDeep, type Plan } from './deep.ts';
import { documentsOnly, figuresNotThere, inDocument, notFound, saysNothing } from './documents.ts';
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
  return [...(input.board?.whatIf ? [WHAT_IF_NOTE] : []), ...(deposits ? [LENDER_NOTE] : []), ...marginNotes(cited, ledger), ...ledger.cautionsFor(cited)];
}
/** `asked`: who noticed that advice was asked for. Only the gate's own cases were written as two sides, so only they are called that. */
function finalise(answer: Answer, session: CopilotSession, asked: AskedBy): Answer {
  const { question } = session.input;
  const clean = cleanUncited(answer, session.ledger, question);
  const cited = usesOf(clean).flatMap((u) => u.citationIds), ours = session.input.documents?.length ? [...new Set(cited)].flatMap((id) => session.ledger.facts.get(id)?.label ?? []) : [];
  const noted = { ...clean, gaps: [...(session.input.documents?.length ? figuresNotThere(session) : []), ...(ours.length ? [`${ACCOUNTS_NOTE}${ours.slice(0, 4).join('; ')}${ours.length > 4 ? ' and others' : ''}.`] : []), ...ownNotes(clean, session), ...(session.input.documents?.length ? clean.gaps.map(inDocument) : clean.gaps)] };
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
export async function factsOnly(input: CopilotInput, deps: AiDeps, reason: { code: string; text: string }, session?: CopilotSession, /** What the AI could at least say is missing. */ draft?: Answer): Promise<CopilotOutcome> {
  // "And its margin?" names nobody. The model had looked somebody up, or the board shows who it is about.
  const looked = session ? [...new Set([...session.ledger.facts.values()].flatMap((f) => (f.company ? [f.company.id] : [])))] : [];
  const aside = looked.length ? (await Promise.all(looked.map((id) => deps.market.getInstrument(id)))).filter((i) => i !== null) : input.recent?.length ? input.recent.slice(-1) : input.board?.onBoard ?? [];
  const { answer, ledger } = input.documents?.length ? await documentsOnly({ ...input, documents: input.documents }, deps, reason.text) : await buildFactsOnly({ aside, question: input.question, userId: input.userId, instruments: input.instruments, reason: reason.text, allowEmbedding: input.allowEmbedding, advice: input.reframe }, deps);
  // Written entirely by code, so it skips the clean-up meant for model text.
  if (draft && session) answer.gaps.splice(1, 0, ...cleanUncited({ ...draft, headline: '', headlineCitationIds: [], sections: [] }, session.ledger, input.question).gaps.map(input.documents?.length ? inDocument : (g) => g));
  if (session && input.documents?.length) answer.gaps.splice(1, 0, ...figuresNotThere(session));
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
  const drawn = Boolean(input.board?.saves), tidy = (a: Answer) => tidyDraft(movedToGaps(withoutExplaining(a, session), ledger), { drawn });
  const draft = tidy(written);
  if (!draft.sections.length || (input.documents?.length && saysNothing(draft.headline))) {
    // Nothing in it could be checked, so a second try would only cost money.
    // A model in doubt calls an order about a chart a question for advice. With nothing said there is no advice in it.
    // And a question whose answer we lack still gets the figures we have.
    const order = /\b(?:chart|board|table|graph|tiles?|block)s?\b/i.test(input.question);
    if (drawn && input.depth === 'quick' && (order ? !asked.reframe : !input.reframe && !SAYS_MISSING.test(written.headline))) return boardOnly(draft, session);
    return factsOnly(input, deps, { code: 'nothing_to_support', text: input.documents?.length ? notFound(session) : 'The AI found nothing in our sources that answers this, so here are the figures and passages we have. It did not use your allowance.' }, session, draft);
  }

  input.onProgress('checking', 'Checking every number and source');
  await lookUpMissing(draft, session, deps);
  const first = validateAnswer(draft, ledger);
  const settled = (a: Answer, v: AnswerValidation) => (v.ok ? a : settle(a, ledger, new Set(v.issues.map((i) => i.where)), blockKey));
  let answer = settled(draft, first);
  let last = answer === draft ? first : validateAnswer(answer, ledger);
  // A figure given to the wrong thing may hide what was meant, so the writer gets one chance to say it. Words alone we settle ourselves.
  const repair = !last.ok || first.issues.some((i) => i.kind === 'misattributed_number' || i.kind === 'unsupported_number' || i.kind === 'wrong_company' || i.kind === 'wrong_speaker');
  if (repair) {
    input.onProgress('repairing', 'Fixing parts that did not match their source');
    const fixed = await session.call('repair', [SYSTEM, REPAIR, ANSWER_FORMAT], [
      session.brief(), `DRAFT\n${JSON.stringify(draft)}`, `REJECTED\n${describeIssues(first)}`, ledger.render(),
    ].join('\n\n'), answerSchema, LIMITS.repair);
    if (input.signal.aborted) return cancelled(session);
    if (fixed.output) {
      const tidied = tidy(fixed.output), again = settled(tidied, validateAnswer(tidied, ledger)), second = validateAnswer(again, ledger);
      // A repair that is worse than the draft is thrown away.
      if (second.ok || trimAnswer(again, ledger).kept >= trimAnswer(answer, ledger).kept) { answer = again; last = second; }
    }
  }
  const trimmed = trimAnswer(answer, ledger);
  const issues = [...summarise(first), ...(last === first ? [] : summarise(last))].slice(0, 30);
  if (trimmed.kept === 0) {
    const fallback = await factsOnly(input, deps, { code: 'nothing_supported', text: 'We could not support the AI’s answer from the sources, so here are the figures and passages instead. It did not use your allowance.' }, session, input.documents?.length ? undefined : answer);
    return { ...fallback, validation: { ...fallback.validation, issues, removedBlocks: trimmed.removed, repaired: true } };
  }
  const original = Math.max(countBlocks(draft), countBlocks(answer));
  const outcome = last.ok ? 'VERIFIED' : 'TRIMMED';
  const final = finalise(leadWithNewest(trimmed.answer, ledger, input.question), session, advice);
  if (deps.adviceCheck && !(await isFreeOfAdvice(session, final))) {
    if (input.signal.aborted) return cancelled(session);
    // No verdict counts as a bad verdict: an answer nobody could check is not shown.
    return factsOnly(input, deps, { code: 'advice_check', text: 'Our last check could not confirm that the AI’s answer was free of investment advice, so here are the figures and passages instead. It did not use your allowance.' }, session);
  }
  return {
    answer: final, citations: ledger.citations(usesOf(final)), outcome, cancelled: false, chargeable: trimmed.kept * 2 >= original && saysSomething(final, ledger),
    modelId: session.modelId, prompts: [...session.promptRefs.values()], usage: session.usage,
    validation: { outcome, validatorVersion: last.validatorVersion, firstPass: first.ok, repaired: repair, removedBlocks: trimmed.removed, advice, issues, reason: null },
    evidence: ledger.toAudit(), thesisDraft: session.draft.thesis,
  };
}

/** What a measure means is said by our own list, so the model's explanations are taken out. Words from a report stay. */
function withoutExplaining(answer: Answer, { ledger, input }: CopilotSession): Answer {
  const find = companyFinder(ledger.companies.values()), clean = (text: string, ids: readonly string[]) => (ids.some((id) => ledger.passages.has(id)) ? text : withoutDenial(withoutDefinitions(text, find), input.question, ids.flatMap((id) => ledger.facts.get(id) ?? [])));
  return { ...answer, headline: clean(answer.headline, answer.headlineCitationIds), sections: answer.sections.map((s) => ({ ...s, blocks: s.blocks.map((b) => ({ ...b, text: clean(b.text, b.citationIds) })).filter((b) => b.text) })).filter((s) => s.blocks.length) };
}
/** "Its ROCE is not available", said without looking. We look, so that what is said of it is true. */
async function lookUpMissing(answer: Answer, { ledger }: CopilotSession, deps: AiDeps): Promise<void> {
  const find = companyFinder(ledger.companies.values()), wanted = new Map<string, Set<string>>();
  for (const { text, citationIds } of [...usesOf(answer), ...answer.gaps.map((g) => ({ text: g, citationIds: [] as string[] }))]) for (const sentence of sentencesOf(text).filter((s) => SAYS_MISSING.test(s))) {
    const named = find(sentence).map((c) => c.id), cited = citationIds.flatMap((id) => ledger.facts.get(id)?.company?.id ?? []), one = [...new Set([...ledger.facts.values()].flatMap((f) => f.company?.id ?? []))];
    const ids = named.length ? named : cited.length ? cited : one.length === 1 ? one : [];
    const keys = findTerms(sentence).flatMap((t) => { const real = [...t.keys].filter((k) => METRIC_BY_KEY.has(k)); return real.length === 1 ? real : []; });
    for (const id of new Set(ids)) for (const k of keys) if (![...ledger.facts.values()].some((f) => f.company?.id === id && f.metricKeys?.length === 1 && f.metricKeys[0] === k)) wanted.set(id, (wanted.get(id) ?? new Set()).add(k));
  }
  await Promise.all([...wanted].slice(0, 4).map(async ([id, keys]) => { const instrument = await deps.market.getInstrument(id); if (instrument) await addMetrics({ deps, ledger }, instrument, [...keys].slice(0, 6), 'ANNUAL', 1); }));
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
