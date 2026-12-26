import { answerSchema, type Answer, type MessageContent } from '../../../contracts/copilot.ts';
import type { Citation } from '../../../contracts/common.ts';
import type { InstrumentRef } from '../../../contracts/company.ts';
import type { ThesisInput } from '../../../contracts/thesis.ts';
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
import type { Fact } from '../validation/factsheet.ts';
import { sentencesOf } from '../validation/sentences.ts';
import { parseComparison, type CompanySpot } from '../validation/comparison.ts';
import { asksForMore, checkText, blockKey, heldAfterAll, NEUTRAL_HEADLINE, cleanUncited, describeIssues, trimAnswer, validateAnswer, type AnswerValidation, type EvidenceIndex } from '../validation/answer.ts';
import { withoutDefinitions, withoutDenial } from '../validation/explain.ts';
import { clausesOf, isAt, isIt, SAYS_MISSING, saysTheSame, spanOf, type Span } from '../validation/missing.ts';
import { leadWithNewest, movedToGaps, settle, withHeld } from '../validation/settle.ts';
import { tidyDraft } from '../validation/tidy.ts';
import { changeHeadline, lackingNotes, marginNotes, needsNoTools, unlikeNotes, readyFor, withCore } from './many.ts';
import { asksBasis, howMeasured, judgesNothing, noAccounts, notWhatFiguresShow } from './own-words.ts';
import { shortName } from '../../../features/company/name.ts';
import { topicMetrics } from '../evidence/topics.ts';
import { ABOUT_BOARD } from '../board/when.ts';
import { findTerms } from '../validation/terms.ts';
import { noSuchYear } from './asked-year.ts';
import { planMemo, runDeep, type Plan, type ReportOutput } from './deep.ts';
import { followGuide } from './guide.ts';
import { account, worthCharging } from './report.ts';
import { documentsOnly, figuresNotThere, inDocument, preciseGaps, unsorted, notFound, saysNothing } from './documents.ts';
import { hasBothSides, inPlainWords, polished, sidesByCompany, withAllPlaces, withReasons, wantsYearBefore, withNewestStep, yearByYear } from './polish.ts';
import { isMetricKey } from '../../../contracts/metrics.ts';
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
  /** Companies the reader may have meant. */ meant?: InstrumentRef[];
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
  return [...(input.board?.whatIf ? [WHAT_IF_NOTE] : []), ...(deposits ? [LENDER_NOTE] : []), ...marginNotes(cited, ledger), ...lackingNotes({ input, ledger }), ...(input.many ? [] : unlikeNotes(cited, ledger)), ...ledger.cautionsFor(cited)];
}
/** A picture is on the board or not. It is never missing from a source. */
const A_PICTURE = /^Not in the sources we have:\s*(?:\w+\s+){0,2}(?:charts?|graphs?|trend\s+lines?|boards?|tables?|pictures?)\b/i;
type Lost = Awaited<ReturnType<typeof noSuchYear>>;
/** The companies a question is about, for a year we may lack. A question about documents is about their years, not ours. */
const askedAbout = ({ documents, many, named, instruments, board }: CopilotInput) => documents?.length ? [] : many?.companies ?? (named?.length ? named : instruments.length ? instruments : board?.onBoard ?? []);
/** That a year is missing comes first. The nearest year follows under its own name, or what we could say about the group. */
export function ledWith(told: Answer, lost: Lost, { named = [], question }: CopilotInput, find: (text: string) => CompanySpot[]): Answer {
  const without = lost ? null : noAccounts(named), verdict = judgesNothing(question), nobody = named.filter((c) => !c.coverage).map((c) => shortName(c));
  // Said first, it need not be said again for each measure.
  const answer = { ...told, headline: without ? `${without} ${told.headline}` : told.headline, gaps: [...(verdict ? [verdict] : []), ...told.gaps.filter((g) => !without || !(/^Not in the sources we have/.test(g) && nobody.some((n) => g.includes(n))))] };
  if (!lost) return answer;
  const own = lost.citationIds.length > 0;
  // Gone only when the headline says all of it: this measure, whole, and no other year.
  const about = (g: string) => lost.years.includes(Number(/\b(?:do not hold figures for|The figures here are not for) (\d{4})/.exec(g)?.[1])) || (/^Not in the sources we have/.test(g) && !asksForMore(g, find) && findTerms(g).every((t) => lost.keys.some((k) => t.keys.has(k))) && spanOf(g).ends.length > 0 && spanOf(g).ends.every((e) => lost.years.includes(e.year)));
  return { ...answer, headline: own ? lost.text : `${lost.lack} ${answer.headline}`, headlineCitationIds: own ? lost.citationIds : answer.headlineCitationIds, gaps: answer.gaps.filter((g) => !about(g)) };
}
/** What our own code already says is missing is not said again in the words of the model. */
export function withoutRepeats(ours: readonly string[], theirs: readonly string[], { companies }: Pick<EvidenceIndex, 'companies'>): string[] {
  const find = companyFinder(companies?.values() ?? []);
  // How a measure is worked out is no such note, and "by region" asks for more than the measure.
  const lacks = ours.filter((o) => /\b(?:do\s+not\s+(?:have|hold)|not\s+(?:available|in\s+the\s+sources))\b/i.test(o));
  return [...ours, ...theirs.filter((g) => asksForMore(g, find) || !lacks.some((o) => saysTheSame(g, o, find)))];
}
/** "Which one would you buy?" "Infosys had the higher ROCE." True, and still a pick. */
function picksOne(a: Answer, { ledger }: CopilotSession): boolean {
  const companiesIn = companyFinder(ledger.companies.values());
  const compared = new Set(usesOf(a).flatMap((u) => u.citationIds).flatMap((id) => [ledger.facts.get(id)?.company?.id ?? [], ...(ledger.passages.get(id)?.companyIds ?? [])].flat())).size > 1;
  return parseComparison(a.headline, companiesIn) !== null || (compared && new Set(companiesIn(a.headline).map((c) => c.id)).size === 1);
}
/** `asked`: who noticed that advice was asked for. Only the gate's own cases were written as two sides, so only they are called that. */
function finalise(answer: Answer, session: CopilotSession, asked: AskedBy, lost: Lost): Answer {
  const { question } = session.input;
  if (session.input.documents?.length) answer = unsorted(answer);
  const { many } = session.input, papers = Boolean(session.input.documents?.length), about = askedAbout(session.input), one = many?.focus ?? (about.length === 1 ? about[0] : null), keys = [...new Set(about.flatMap((c) => topicMetrics(question, c.entityType).asked))];
  const lead = asked ? null : (one && notWhatFiguresShow(question, one, keys, session.ledger)) ?? changeHeadline(session);
  const basis = !papers && asksBasis(question) ? howMeasured(keys, session.ledger) : null;
  const led = lead ? { ...answer, headline: lead.text, headlineCitationIds: lead.citationIds } : answer, picks = asked !== null && picksOne(led, session);
  // Before repeats go: a sentence with last year's figure beside the newest one is not a repeat.
  const stepped = papers || asked || session.input.many ? led : withNewestStep(led, session.ledger, question);
  const clean = cleanUncited(papers ? led : polished(stepped, { ledger: session.ledger, question, quick: session.input.depth === 'quick', keepsHeadline: !picks }), session.ledger, question);
  if (basis) clean.sections = [...clean.sections, { title: 'How it is measured', blocks: [basis] }];
  // The model sees lists called FACTS and PLACES. A reader does not.
  clean.followUps = clean.followUps.map((f) => f.replace(/\s+(?:in|from|of|among)\s+(?:the\s+|these\s+|your\s+)?(?:facts|places|changes|ledger|evidence)\b/gi, ''));
  const ours = papers ? [...new Set(usesOf(clean).flatMap((u) => u.citationIds))].flatMap((id) => session.ledger.facts.get(id)?.label ?? []) : [];
  const accounts = ours.length ? [`${ACCOUNTS_NOTE}${ours.slice(0, 4).join('; ')}${ours.length > 4 ? ' and others' : ''}.`] : [];
  // What a document lacks is another matter than what our database lacks, so neither takes the other's place.
  const noted = { ...clean, gaps: papers ? [...figuresNotThere(session), ...accounts, ...ownNotes(clean, session), ...preciseGaps(clean.gaps, session).map(inDocument)] : withoutRepeats(ownNotes(clean, session), clean.gaps.filter((g) => !A_PICTURE.test(g)), session.ledger) };
  const sided = asked ? sidesByCompany(noted, session.ledger) : noted;
  const placed = papers ? sided : !many ? yearByYear(sided, session.ledger, question) : many.change ? sided : withAllPlaces(sided, many.keys, session.ledger);
  const full = papers ? placed : inPlainWords({ ...placed, gaps: withReasons(placed.gaps, session.ledger) });
  if (!asked) return ledWith(full, lost, session.input, companyFinder(session.ledger.companies.values()));
  return withReframe(picks ? { ...full, headline: NEUTRAL_HEADLINE, headlineCitationIds: [] } : full, asked === 'rules' && hasBothSides(full) ? REFRAME_NOTE : NO_ADVICE_NOTE);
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

/** What two searches of one run found. The ids of the second would clash, and nothing here is cited by id. */
const together = (a: EvidenceIndex, b: EvidenceIndex): EvidenceIndex => ({ ...a, facts: new Map([...a.facts, ...[...b.facts].map(([id, f]) => [`b:${id}`, f] as const)]), companies: new Map([...(a.companies ?? []), ...(b.companies ?? [])]) });

/** Facts and passages chosen by rules. Used when AI is off, over budget, failing, or could not support its answer. */
export async function factsOnly(input: CopilotInput, deps: AiDeps, reason: { code: string; text: string }, session?: CopilotSession, /** What the AI could at least say is missing. */ draft?: Answer): Promise<CopilotOutcome> {
  // "And its margin?" names nobody. The model had looked somebody up, or the board shows who it is about.
  const looked = session ? [...new Set([...session.ledger.facts.values()].flatMap((f) => (f.company ? [f.company.id] : [])))] : [];
  const aside = looked.length ? (await Promise.all(looked.map((id) => deps.market.getInstrument(id)))).filter((i) => i !== null) : input.strangers?.length ? [] : input.recent?.length ? input.recent.slice(-1) : input.board?.onBoard ?? [];
  const found = input.documents?.length ? await documentsOnly({ ...input, documents: input.documents }, deps, reason.text) : await buildFactsOnly({ aside, ...(input.many ? { many: input.many } : {}), question: input.question, userId: input.userId, instruments: input.instruments, reason: reason.text, allowEmbedding: input.allowEmbedding, advice: input.reframe }, deps);
  // Written entirely by code, so it skips the clean-up meant for model text.
  // The figures shown here count too: what they give is not missing.
  let { answer } = found;
  const { ledger } = found;
  if (session && input.documents?.length) answer.gaps.splice(1, 0, ...figuresNotThere(session), ...(draft ? cleanUncited({ ...draft, headline: '', headlineCitationIds: [], sections: [] }, session.ledger, input.question).gaps.flatMap((g) => preciseGaps([g], session)).map(inDocument) : []));
  else if (draft && session) {
    const companies = new Map([...session.ledger.companies, ...ledger.companies]), notes = { ...draft, headline: '', headlineCitationIds: [], sections: [] };
    await lookUpMissing(notes, ledger, deps, companies);
    const known: EvidenceIndex = { facts: ledger.facts, passages: ledger.passages, companies }, held = heldAfterAll(draft.gaps, known, input.question), more = withHeld(answer, held, known, Boolean(input.many)), first = more.sections[0]?.blocks[0];
    answer = answer.sections.length || !first ? more : { ...more, headline: first.text, headlineCitationIds: first.citationIds, gaps: more.gaps.filter((g) => !g.startsWith('We could not tell which company')) };
    // "The figures here are not for 2024" was true before one of 2024 was added.
    const shown = held.map((f) => f.periodEnd?.slice(0, 4));
    answer = { ...answer, gaps: answer.gaps.filter((g) => !shown.includes(/^The figures here are not for (\d{4})/.exec(g)?.[1])) };
    const theirs = cleanUncited(notes, together(session.ledger, ledger), input.question).gaps;
    answer.gaps.splice(1, 0, ...withoutRepeats(answer.gaps, theirs, { companies }).slice(answer.gaps.length));
  }
  // The reason was written before anyone knew whether there are figures.
  if (!answer.sections.length) answer = { ...answer, gaps: answer.gaps.map((g) => (g === reason.text ? g.replace(/,? so here are the figures and passages(?: we (?:have|found)| instead)?\./, '. We have no figures or passages for this either.') : g)) };
  if (!input.reframe) answer = ledWith(answer, await noSuchYear(input.question, askedAbout(input), ledger, deps, input.many?.points), input, companyFinder(ledger.companies.values()));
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
  const report: { of?: ReportOutput } = {}, o = await run(asked, deps, report), { steps, written } = report.of ?? {};
  if (!steps || o.cancelled) return o;
  // The person approved a plan. They get each step of it, or a sentence that says which one is missing and why.
  const { done, notes } = account(o.answer, steps);
  if (o.outcome === 'FACTS_ONLY') return { ...o, answer: { ...o.answer, gaps: [...o.answer.gaps, 'This is not the full report of your plan. None of its steps could be written up.'] } };
  // Half a report is not what was paid for.
  return { ...o, answer: { ...o.answer, gaps: [...o.answer.gaps, ...notes] }, chargeable: o.chargeable && written === true && worthCharging(done, steps) };
}
async function run(asked: CopilotInput, deps: AiDeps, report: { of?: ReportOutput }): Promise<CopilotOutcome> {
  let input = asked;
  const session = new CopilotSession(input, deps);
  const { ledger } = session;
  const { answer: written, failure, asksForAdvice } = input.depth === 'deep' ? (report.of = await runDeep(session)) : await runQuick(session);
  if (input.signal.aborted) return cancelled(session);
  if (!written) return factsOnly(input, deps, { code: `ai_${failure ?? 'failed'}`, text: 'The AI could not finish this answer, so here are the figures and passages we found. It did not use your allowance.' }, session);

  const advice: AskedBy = asked.reframe ? 'rules' : asksForAdvice ? 'model' : null;
  input = { ...asked, reframe: advice !== null };
  const drawn = Boolean(input.board?.saves), tidy = (a: Answer) => tidyDraft(movedToGaps(withoutExplaining(a, session), ledger), { drawn });
  // A comparison of many has its core written by code, so what the model could not say in words we can check needs no second call.
  const { many } = input, own = many && !advice && needsNoTools(input.question, many) ? readyFor(session) : null;
  const passes = (t: { text: string; citationIds: string[] }, title?: string) => !checkText({ where: '', ...t, requireCitation: true, title }, ledger).length;
  const cored = (a: Answer) => (own ? withCore(a, own, passes, companyFinder(ledger.companies.values())) : a);
  const tidied = cored(tidy(written));
  if (!tidied.sections.length || (input.documents?.length && saysNothing(tidied.headline))) {
    // Nothing in it could be checked, so a second try would only cost money.
    // A model in doubt calls an order about a chart a question for advice. With nothing said there is no advice in it.
    // And a question whose answer we lack still gets the figures we have.
    const order = ABOUT_BOARD.test(input.question);
    if (drawn && input.depth === 'quick' && (order ? !asked.reframe : !input.reframe && !SAYS_MISSING.test(written.headline))) return boardOnly(tidied, session);
    return factsOnly(input, deps, { code: 'nothing_to_support', text: input.documents?.length ? notFound(session) : 'The AI found nothing in our sources that answers this, so here are the figures and passages we have. It did not use your allowance.' }, session, tidied);
  }

  input.onProgress('checking', 'Checking every number and source');
  // Called missing, and we have it: the figure takes the place of the note.
  const complete = async (a: Answer, gaps = a.gaps) => { await lookUpMissing(a, ledger, deps); return withHeld(a, heldAfterAll(gaps, ledger, input.question), ledger, Boolean(many)); };
  const { answer: draft, notes: guideNotes } = await followGuide(await complete(tidied), session);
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
      const mended = (await followGuide(await complete(cored(tidy(fixed.output)), [...draft.gaps, ...fixed.output.gaps]), session)).answer, again = settled(mended, validateAnswer(mended, ledger)), second = validateAnswer(again, ledger);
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
  const lead = leadWithNewest(trimmed.answer, ledger, input.question);
  if (!advice && !many && !input.documents?.length) await lookUpYearBefore(lead, session, deps);
  if (input.signal.aborted) return cancelled(session);
  const clean = finalise(lead, session, advice, await noSuchYear(input.question, askedAbout(input), ledger, deps, many?.points)), final = { ...clean, gaps: [...clean.gaps, ...guideNotes] };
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
async function lookUpMissing(answer: Answer, ledger: CopilotSession['ledger'], deps: AiDeps, companies: CopilotSession['ledger']['companies'] = ledger.companies): Promise<void> {
  if (ledger.aboutDocuments) return;
  const find = companyFinder(companies.values()), wanted = new Map<string, { id: string; key: string; span: Span }>();
  const facts = [...ledger.facts.values()], one = [...new Set(facts.flatMap((f) => f.company?.id ?? []))];
  for (const { text, citationIds } of [...usesOf(answer), ...answer.gaps.map((g) => ({ text: g, citationIds: [] as string[] }))]) for (const c of sentencesOf(text).flatMap((s) => clausesOf(s, find))) {
    if (!c.missing || !c.key) continue;
    const cited = citationIds.flatMap((id) => ledger.facts.get(id)?.company?.id ?? []), { key, span } = c;
    for (const id of new Set(c.who.length ? c.who.map((w) => w.id) : cited.length ? cited : one.length === 1 ? one : [])) {
      const there = (ends: Span['ends']) => facts.some((f) => f.company?.id === id && isIt({ ...c, span: { ...span, ends } }, f));
      if (span.ends.length ? span.ends.some((e) => !there([e])) : !there([])) wanted.set(`${id} ${key} ${span.type} ${span.ends.map((e) => e.text).join()}`, { id, key, span });
    }
  }
  await Promise.all([...wanted.values()].slice(0, MOST_LOOK_UPS).map(async ({ id, key, span }) => {
    // One look-up more or less must not cost the reader the answer. Without it the sentence is refused as before.
    try {
      const instrument = await deps.market.getInstrument(id), points = instrument ? await deps.market.getMetrics(id, [key], { periodType: span.type ?? 'ANNUAL', limit: span.ends.length ? 40 : 1 }) : [];
      const facts = points.sort((a, b) => b.periodEnd.localeCompare(a.periodEnd)).map((p) => ({ p, at: span.ends.some((e) => isAt({ periodEnd: p.periodEnd, periodType: p.periodType, company: { country: instrument!.country } } as Fact, span.type, e)) }));
      for (const { p, at } of facts) if (at || p === facts[0].p) ledger.addMetric(instrument!, p);
    } catch { /* told apart by what is still missing */ }
  }));
}
/** The model looked up one year only. What changed in it needs the year before as well. */
async function lookUpYearBefore(answer: Answer, { ledger, input, timeLeft }: CopilotSession, deps: AiDeps): Promise<void> {
  const yearOf = (f: { periodEnd?: string | null }) => Number(f.periodEnd!.slice(0, 4)), facts = [...ledger.facts.values()];
  const alone = wantsYearBefore(answer, input.question, ledger.facts).filter((f) => isMetricKey(f.metricKeys![0]!) && !facts.some((o) => o.value !== null && o.periodType === 'ANNUAL' && o.company?.id === f.company!.id && o.metricKeys?.length === 1 && o.metricKeys[0] === f.metricKeys![0] && yearOf(o) === yearOf(f) - 1));
  if (!alone.length || input.signal.aborted) return;
  let timer: NodeJS.Timeout | undefined, stop = () => {};
  // The answer is ready. It waits as long as for any look-up of figures, and leaves half of what is left to the last check.
  const enough = new Promise<null>((done) => { stop = () => done(null); timer = setTimeout(stop, Math.min(8000, timeLeft / 2)); input.signal.addEventListener('abort', stop, { once: true }); });
  await Promise.all([...Map.groupBy(alone, (f) => f.company!.id)].map(async ([id, own]) => {
    // Without it the answer stands as it is. What comes too late is not added.
    const found = await Promise.race([enough, Promise.all([deps.market.getInstrument(id), deps.market.getMetrics(id, own.map((f) => f.metricKeys![0]!), { periodType: 'ANNUAL' })]).catch(() => null)]);
    if (found?.[0]) for (const p of found[1]) if (p.value !== null && own.some((f) => f.metricKeys![0] === p.key && yearOf(p) >= yearOf(f) - 1)) ledger.addMetric(found[0], p);
  }));
  clearTimeout(timer);
  input.signal.removeEventListener('abort', stop);
}
const MOST_LOOK_UPS = 12;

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
