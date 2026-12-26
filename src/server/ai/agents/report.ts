import type { FilingSummary } from '../../../contracts/index.ts';
import type { PlanSection } from '../../../contracts/plan.ts';
import type { Answer } from '../../../contracts/copilot.ts';
import { list } from '../../../lib/board/rules.ts';
import { shortName } from '../../../features/company/name.ts';
import { longDate } from '../evidence/format.ts';
import { safeLabel } from '../evidence/untrusted.ts';
import { fundingOf } from '../evidence/lender-debt.ts';
import { NOT_PAID, topicMetrics } from '../evidence/topics.ts';
import { pickComparable } from '../tools/filing-tools.ts';
import { addMetrics } from '../tools/market-tools.ts';
import { checkText, type EvidenceIndex } from '../validation/answer.ts';
import type { Fact } from '../validation/factsheet.ts';
import { sayFacts } from '../validation/settle.ts';
import type { CopilotSession } from './session.ts';

/** What a full report can be made from. A plan may promise that and nothing else, and what was approved is answered step by step. */
export interface Holdings { names: string[]; /** Reports whose text we can read. */ readable: FilingSummary[]; /** Two of the same kind for one company, so that they can be compared. */ pair: boolean; lines: string[] }
/** Null when no company is known yet, so nothing can be said about it. */
export async function whatWeHold({ input, deps }: { input: Pick<CopilotSession['input'], 'instruments' | 'userId'>; deps: Pick<CopilotSession['deps'], 'filings'> }): Promise<Holdings | null> {
  if (!input.instruments.length) return null;
  const all = await Promise.all(input.instruments.map(async (i) => ({ i, filings: (await deps.filings.listFilings(i.id, input.userId)).filter((f) => f.status === 'INDEXED' || f.status === 'PARSED') })));
  return {
    names: input.instruments.map((i) => shortName(i)), readable: all.flatMap((a) => a.filings), pair: all.some((a) => pickComparable(a.filings) !== null),
    lines: all.map(({ i, filings }) => `- ${safeLabel(i.name, 80)}: ${i.coverage ? 'reported figures by year' : 'no reported figures'}; ${filings.length ? `reports that can be read: ${filings.slice(0, 6).map((f) => `${safeLabel(f.title, 80)}${f.periodEnd ? ` (${longDate(f.periodEnd)})` : ''}`).join(', ')}${pickComparable(filings) ? '' : '. No earlier one to compare with'}` : 'no report or filing that can be read, so no words of the company, its management or its auditor'}`),
  };
}

const READS = /\b(?:reports?|filings?|documents?|transcripts?|auditors?|management|notes\s+to)\b/i, EARLIER = /\b(?:earlier|previous|prior|older|last\s+year|year\s+before)\b/i;
/** Why this step cannot be done, or null when it can. */
export function cannotDo(step: string, held: Holdings | null): string | null {
  if (!held || !READS.test(step)) return null;
  if (!held.readable.length) return `we have no report of ${list(held.names)} that we can read`;
  return EARLIER.test(step) && !held.pair ? `we have no earlier report of ${list(held.names)} to compare with` : null;
}
/** A note is written only when the charts cannot show a point, so it is never promised. */
export const canShow = (section: PlanSection, held: Holdings | null): boolean => section !== 'note' && (section !== 'quotes' || !held || held.readable.length > 0);

export interface Finding { text: string; citationIds: string[] }
/** One step of the approved plan with what came of it. `why`: the reason when nothing did. */
export interface StepResult { step: string; findings: Finding[]; why: string | null; /** The person wrote this step, and our sources have nothing for it. That is no failure of ours. */ theirs?: boolean }
const inAnswer = (r: StepResult, cited: ReadonlySet<string>) => r.findings.some((f) => f.citationIds.some((id) => cited.has(id)));
const citedIn = (a: Answer) => new Set([...a.headlineCitationIds, ...a.sections.flatMap((s) => s.blocks.flatMap((b) => b.citationIds))]);

const FUNDING: readonly [RegExp, string][] = [[/\b(?:loans?|loan\s+book|lending|lends?|advances)\b/i, 'x:loans'], [/\bdeposits?\b/i, 'x:deposits'], [/\b(?:borrow\w*|debts?|owes?|funding)\b/i, 'x:debt']];
const BAD_LOANS = new RegExp(NOT_PAID, 'gi');
/**
 * A step about figures we hold is never lost to the words of the model. Each measure of a refused sentence is told by our
 * own code, and when nothing of the step is left, the measures its own words name. Newest year against the one before.
 */
export async function toldByCode(step: string, refused: readonly Finding[], kept: readonly Finding[], { input, ledger, deps }: CopilotSession): Promise<Finding[]> {
  const measure = (f: Fact | undefined) => (f?.metricKeys?.length === 1 && f.company && !f.derived && f.periodType === 'ANNUAL' ? `${f.company.id} ${f.metricKeys[0]}` : null);
  const of = (list: readonly Finding[]) => new Set(list.flatMap((x) => x.citationIds.flatMap((id) => measure(ledger.facts.get(id)) ?? [])));
  const said = of(kept);
  const tell = (wanted: Iterable<string>): Finding[] => [...wanted].filter((m) => !said.has(m)).flatMap((m) => {
    const mine = [...ledger.facts.values()].filter((f) => f.value !== null && measure(f) === m), told = sayFacts(mine, { measures: 1, years: 2 });
    return told && !checkText({ where: 'finding', ...told, requireCitation: true }, ledger).length ? [told] : [];
  }).slice(0, MOST_TOLD);
  const first = tell(of(refused));
  if (first.length || kept.length) return first;
  const wanted = new Set<string>(), words = step.replace(BAD_LOANS, ' ');
  for (const i of input.instruments) {
    const lines = i.entityType === 'BANK' || i.entityType === 'NBFC' ? FUNDING.filter(([p]) => p.test(words)).map(([, k]) => k) : [], { asked } = topicMetrics(step, i.entityType);
    // A look-up that fails leaves the step as it was: said to be missing.
    try { await Promise.all([lines.length ? fundingOf(i, 2, { deps, ledger }, { loans: true }) : null, asked.length ? addMetrics({ deps, ledger }, i, asked, 'ANNUAL', 2) : null]); } catch { continue; }
    for (const k of [...lines, ...asked]) wanted.add(`${i.id} ${k}`);
  }
  return tell(wanted);
}
const MOST_TOLD = 5;

/** Of one step this many sentences go back in at most. The rest is detail. */
const PUT_BACK = 4;
/**
 * What a step found and the writer left out goes back in: a step without a trace, and each measure that is nowhere in the
 * answer. These sentences passed the checker already.
 */
export function withEveryStep(answer: Answer, results: readonly StepResult[], facts: EvidenceIndex['facts']): Answer {
  const cited = citedIn(answer), about = (ids: Iterable<string>) => [...ids].flatMap((id) => { const f = facts.get(id); return f?.metricKeys?.map((k) => `${f.company?.id} ${k}`) ?? []; }), told = new Set(about(cited));
  const lost = results.flatMap((r) => {
    const absent = !inAnswer(r, cited);
    return r.findings.filter((f) => { const own = about(f.citationIds), fresh = own.length ? own.every((k) => !told.has(k)) : absent; if (fresh) for (const k of own) told.add(k); return fresh; }).slice(0, PUT_BACK);
  });
  return lost.length ? { ...answer, sections: [...answer.sections, { title: 'What the research found', blocks: lost }] } : answer;
}
/** How much of the plan the reader got, and a plain sentence for each step they did not get. */
export function account(answer: Answer, results: readonly StepResult[]): { done: number; notes: string[] } {
  const cited = citedIn(answer), missed = results.flatMap((r, i) => (inAnswer(r, cited) ? [] : [{ r, n: i + 1 }]));
  return {
    done: results.length - missed.length,
    notes: missed.map(({ r, n }) => `Step ${n} of the plan, “${r.step.length > 140 ? `${r.step.slice(0, 137).trimEnd()}…` : r.step.replace(/[.\s]+$/, '')}”, is not in this report: ${r.why ?? 'what it found did not pass our checks'}.`),
  };
}
/** Whether enough of the plan is there to charge for: half of what could be expected of us, and at least one step. Else a plan padded with steps that lead nowhere would be free. */
export const worthCharging = (done: number, results: readonly StepResult[]): boolean => done > 0 && done * 2 >= results.filter((r) => !r.theirs).length;
