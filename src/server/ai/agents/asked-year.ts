import { shortName } from '../../../features/company/name.ts';
import { list } from '../../../lib/board/rules.ts';
import type { InstrumentRef, MetricPoint } from '../../../contracts/index.ts';
import { ENOUGH, nearestYear } from '../../finance/change.ts';
import type { EvidenceLedger } from '../evidence/ledger.ts';
import { inAskedOrder, topicMetrics } from '../evidence/topics.ts';
import type { AiDeps } from '../types.ts';
import { labelOf, type Told } from '../validation/changes.ts';
import { yearsIn } from '../validation/comparison.ts';
import type { Fact } from '../validation/factsheet.ts';
import { QUARTER } from '../validation/missing.ts';
import { sayFacts } from '../validation/settle.ts';

/** The two sentences about what we lack. They cite nothing, because there is nothing to cite. */
export const LACK = /^(?:We do not have [^.]+ for \d{4}(?: or \d{4})*\. Our figures run from \d{4} to \d{4}\.(?: The nearest year is \d{4}:)?\s*|We do not have figures for [^.]+\. The answer is about [^.]+\.\s*)/;
const MOST_YEARS = 20;
const yearOf = (p: { periodEnd: string }) => Number(p.periodEnd.slice(0, 4));
/**
 * What to say first when a year was asked for that none of these companies has a figure for: that we lack it, which years
 * we have, and the nearest one under its own name. Without it the answer would lead with another year as if it were the one.
 * Null when every year is there, or the question names no measure.
 */
export async function noSuchYear(question: string, companies: readonly InstrumentRef[], ledger: EvidenceLedger, { market }: Pick<AiDeps, 'market'>, loaded?: ReadonlyMap<string, readonly MetricPoint[]>): Promise<(Told & { /** The first part alone, to stand before an answer about a whole group. */ lack: string; years: number[]; keys: string[] }) | null> {
  // "ROCE, and debt to equity in 2011": the year belongs to the second part. The rest is answered as usual.
  const clause = question.split(/[;?]|,\s*(?:and|but|also|plus)\b/i).find((c) => yearsIn(c).length) ?? '', years = [...new Set(yearsIn(question))].sort();
  if (!years.length || !companies.length || QUARTER.test(question)) return null;
  const keys = inAskedOrder(question, [...new Set(companies.flatMap((c) => topicMetrics(question, c.entityType).asked))]).slice(0, 4);
  if (!keys.length || (topicMetrics(clause, companies[0].entityType).asked.length > 0 && keys.some((k) => !topicMetrics(clause, companies[0].entityType).asked.includes(k)))) return null;
  const points = await Promise.all(companies.map(async (c) => ({ c, all: (loaded?.get(c.id) ?? await market.getMetrics(c.id, keys, { periodType: 'ANNUAL', limit: MOST_YEARS })).filter((p) => p.periodType === 'ANNUAL' && p.status === 'OK' && p.value !== null && keys.includes(p.key)) })));
  const heldOf = (some: readonly string[]) => points.flatMap((p) => p.all.filter((x) => some.includes(x.key)).map(yearOf)), lostOf = (k: string) => { const have = heldOf([k]); return have.length ? years.filter((y) => !have.includes(y)) : []; };
  // Each measure by itself: that one of them has the year says nothing about the other. The first that lacks it is told, with those like it.
  const without = keys.filter((k) => lostOf(k).length), short = without.filter((k) => lostOf(k).join() === lostOf(without[0]).join()), held = heldOf(short), lost = without.length ? lostOf(without[0]) : [];
  if (!held.length || !lost.length) return null;
  const who = companies.length >= ENOUGH + 1 ? 'any of these companies' : list(companies.map((c) => shortName(c))), names = list(short.map(labelOf)), first = Math.min(...held), last = Math.max(...held);
  const lack = `We do not have ${names} for ${who} for ${lost.join(' or ')}. Our figures run from ${first} to ${last}.`;
  // One of the asked years is there: that one is the answer, and only the lack is said before it.
  const near = lost.length === years.length && short.length === keys.length ? nearestYear(lost.at(-1)!, held) : null;
  const facts = near === null ? [] : points.flatMap(({ c, all }) => keys.flatMap((k): Fact[] => { const p = all.find((x) => x.key === k && yearOf(x) === near), f = p && ledger.addMetric(c, p); return f ? [f] : []; }));
  const said = facts.length && companies.length <= ENOUGH ? sayFacts(facts, { measures: 6, years: 1, brief: true }) : null;
  return { text: said ? `${lack} The nearest year is ${near}: ${said.text}` : lack, lack, citationIds: said?.citationIds ?? [], years: lost, keys: short };
}
