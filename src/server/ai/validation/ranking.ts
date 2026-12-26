import { displayValue } from '../evidence/format.ts';
import { yearCompared } from '../../finance/change.ts';
import { yearsIn, type CompanySpot } from './comparison.ts';
import type { Fact } from './factsheet.ts';
import { findTerms, type Term } from './terms.ts';

/**
 * "HDFC Bank has the lowest gross NPA of the seven banks", "third highest". A place among several companies is a claim
 * about all of them, so the sentence is read whole like a comparison of two (comparison.ts), and the place is worked out
 * again from every figure of that measure and year that this run has looked up. The sentence has to say among how many,
 * because we never hold every company there is.
 */
export const PLACE = String.raw`(?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|2nd|3rd|[4-9]th|10th|joint)`;
const RANKED = new RegExp(String.raw`\b(?:(${PLACE})[\s-]+)?(lowest|smallest|least|highest|largest|biggest|most)\b`, 'gi');
export const ORDINAL: Record<string, number> = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, '2nd': 2, '3rd': 3, '4th': 4, '5th': 5, '6th': 6, '7th': 7, '8th': 8, '9th': 9, '10th': 10 };
export const NUMBER: Record<string, number> = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const KIND = String.raw`(?:(?:private|public)(?:[\s-]+sector)?\s+)?(?:banks|companies|lenders|peers)`;
export const AMONG = new RegExp(String.raw`\b(?:of|among|amongst|between|out\s+of|across)\s+(?:the\s+|these\s+|those\s+)?(${Object.keys(NUMBER).join('|')}|\d{1,2}(?![\d.,%]))(?:\s+${KIND})?(?:\s+(?:here|compared|shown|we\s+(?:compared?|have\s+figures\s+for)))?`, 'i');
/** One company against its own past is another kind of claim. */
const OVER_TIME = /\b(?:its|their|own)\s+(?:\w+\s+)?(?:lowest|highest|smallest|largest|biggest|least|most)\b|\b(?:since|ever|record|all[\s-]time)\b|\b(?:in|over|for|of)\s+(?:the\s+)?(?:last\s+|past\s+)?(?:\w+)\s+(?:years|quarters)\b/i;
export const NOT = /\b(?:not|never|no|nor|neither|without|hardly|except|excluding)\b|n['’]t\b/i;
const words = (list: string) => new Set(list.trim().split(/\s+/));
export const PLAIN = words(`a an the and both while whereas with against at of in for on by as to is are was were has have had stood came comes come posted reported reports shows showed followed its it that their year years ended ending latest last most recent fiscal financial fy march
  bank banks company companies lender lenders peers among amongst these those here ratio figure s respectively then next just also jan feb mar apr may jun jul aug sep oct nov dec january february april june july august september october november december`);

interface Claim { company: string; term: Term; place: number; joint: boolean; low: boolean }
type Parsed = { claims: Claim[]; size: number } | { problem: string };

/** Null when the sentence puts nobody in a place. */
export function parseRanking(sentence: string, companiesIn: (text: string) => CompanySpot[]): Parsed | null {
  const spots = companiesIn(sentence), outside = (at: number) => !spots.some((s) => at >= s.start && at < s.end);
  const marks = [...sentence.matchAll(RANKED)].filter((m) => outside(m.index) && !/^most$/i.test(m[2]) || /\bthe\s+$/i.test(sentence.slice(0, m.index)));
  if (!marks.length || !spots.length || OVER_TIME.test(sentence)) return null;
  const problem = (why: string): Parsed => ({ problem: `gives a place among companies in a way we cannot check (${why}). Write "<company> had the lowest <measure> of the seven banks in <year>, at <figure>", at most two companies in a sentence` });
  if (NOT.test(sentence)) return problem('it is said with a "not"');
  const among = AMONG.exec(sentence);
  if (!among) return problem('it does not say among how many');
  const size = NUMBER[among[1].toLowerCase()] ?? Number(among[1]);
  // "Third highest" is no measure, and neither is a bare "bad loans", which may be before or after what is set aside.
  const terms = findTerms(sentence).filter((t) => outside(t.start));
  if (!terms.length) return problem('no measure is named');
  const named = [...new Map(spots.map((s) => [s.id, s])).values()];
  if (named.length > 1 && named.length !== marks.length) return problem('it is not clear who has which place');
  const before = spots[0].start < marks[0].index;
  // Each company has to stand on the same side of its own place, or "A, the lowest, B" could be read both ways.
  if (named.length > 1 && marks.some((m, i) => { const mine = named[i], next = marks[i + 1]?.index ?? Infinity, last = marks[i - 1]?.index ?? -1; return before ? !(mine.start < m.index && mine.start > last) : !(mine.start > m.index && mine.start < next); })) return problem('it is not clear who has which place');
  let term: Term | null = null;
  const claims: Claim[] = [];
  for (const [i, m] of marks.entries()) {
    const end = m.index + m[0].length, next = marks[i + 1]?.index ?? Infinity;
    term = terms.find((t) => t.start >= end && t.start < next && /^[\s\w-]*$/.test(sentence.slice(end, t.start)) && t.start - end < 12) ?? term ?? terms.filter((t) => t.end <= m.index).at(-1) ?? null;
    if (!term) return problem('no measure is named');
    if (term.keys.size !== 1) return problem(`"${term.text}" can mean more than one measure`);
    const word = m[1]?.toLowerCase();
    claims.push({ company: (named.length > 1 ? named[i] : named[0]).id, term, place: word && word !== 'joint' ? ORDINAL[word] : 1, joint: word === 'joint', low: /lowest|smallest|least/i.test(m[2]) });
  }
  // "The lowest gross NPA and net interest margin": the second measure would go unchecked.
  if (terms.some((t) => !claims.some((c) => [...t.keys].some((k) => c.term.keys.has(k))))) return problem('more than one measure for one place');
  const cut = [...spots, ...terms, ...marks.map((m) => ({ start: m.index, end: m.index + m[0].length })), { start: among.index, end: among.index + among[0].length }].sort((a, b) => b.start - a.start).reduce((s, x) => `${s.slice(0, x.start)} ${s.slice(x.end)}`, sentence);
  const rest = (cut.replace(/['’]s?\b/g, ' ').replace(/\bfy\s?\d+/gi, ' ').replace(/\d[\d.,]*\s?%?/g, ' ').toLowerCase().match(/\p{L}+/gu) ?? []).filter((w) => !PLAIN.has(w));
  return rest.length ? problem(`the words ${[...new Set(rest)].slice(0, 4).join(', ')}`) : { claims, size };
}

export const shown = (f: Fact) => displayValue(f.value, f.unit, f.currency);
export const countable = (f: Fact) => f.value !== null && !f.unlike && !f.derived && f.periodType !== 'QUARTER' && f.metricKeys?.length === 1 && Boolean(f.periodEnd) && f.company !== undefined;
/** The same measure in the same year for every company that was looked up. The last day may differ. */
const besides = (mine: Fact, all: readonly Fact[]) => [...new Map(all.filter((f) => countable(f) && f.metricKeys![0] === mine.metricKeys![0] && f.periodEnd!.slice(0, 4) === mine.periodEnd!.slice(0, 4)).map((f) => [f.company!.id, f])).values()];
const placeFrom = (mine: Fact, others: readonly Fact[], low: boolean) => 1 + others.filter((f) => shown(f) !== shown(mine) && (low ? f.value! < mine.value! : f.value! > mine.value!)).length;

export const NTH = ['', '', 'second ', 'third ', 'fourth ', 'fifth ', 'sixth '];
export const SIZE = Object.fromEntries(Object.entries(NUMBER).map(([w, n]) => [n, w]));
export const LABEL: Record<string, string> = { gross_npa: 'gross NPA', net_npa: 'net NPA' };
const yearOf = (f: Fact) => Number(f.periodEnd!.slice(0, 4));
/** The place of one figure in our own words, counted from the nearer end. Null when it has none: too few companies, or a tie. */
export function placeInWords(mine: Fact, all: readonly Fact[], name: string, measure: string): string | null {
  if (!countable(mine)) return null;
  const others = besides(mine, all), n = others.length, size = SIZE[n], year = yearOf(mine);
  if (!size || new Set(others.map((f) => f.currency ?? f.unit)).size > 1 || others.filter((f) => shown(f) === shown(mine)).length > 1) return null;
  const [low, high] = [placeFrom(mine, others, true), placeFrom(mine, others, false)], place = Math.min(low, high);
  return NTH[place] === undefined ? null : `${name} had the ${NTH[place]}${low <= high ? 'lowest' : 'highest'} ${LABEL[mine.metricKeys![0]] ?? measure} of the ${size} ${others.every((f) => /\bbank\b/i.test(f.company!.name)) ? 'banks' : 'companies'} in ${year}, at ${shown(mine)}.`;
}
const CALLED_PLACE = new RegExp(String.raw`\b(?:first|last|top|bottom|${PLACE})\s+(?:place|position|spot|rank)\b|\brank(?:s|ed)\b`, 'i');
/** Whether a sentence puts a company in a place, rightly or not. */
export const saysPlace = (sentence: string): boolean => CALLED_PLACE.test(sentence) || new RegExp(RANKED.source, 'i').test(sentence) && !OVER_TIME.test(sentence);

/** Null when there is no such claim, an empty string when every place is right, and otherwise what is wrong. `all`: every figure of this run. */
export function rankingProblem(sentence: string, cited: readonly Fact[], all: readonly Fact[], companiesIn: (text: string) => CompanySpot[]): string | null {
  if (!cited.some((f) => f.company && f.metricKeys?.length)) return null;
  if (CALLED_PLACE.test(sentence) && companiesIn(sentence).length) return 'gives a place that is not said with lowest or highest. Write "<company> had the second lowest <measure> of the seven banks in <year>"';
  const p = parseRanking(sentence, companiesIn);
  if (!p) return null;
  if ('problem' in p) return p.problem;
  const [year] = yearsIn(sentence);
  for (const c of p.claims) {
    const [key] = c.term.keys;
    const usable = all.filter((f) => countable(f) && f.metricKeys![0] === key);
    const mine = usable.filter((f) => f.company!.id === c.company && cited.some((x) => x.id === f.id) && (!year || f.periodEnd!.startsWith(String(year)))).sort((a, b) => b.periodEnd!.localeCompare(a.periodEnd!))[0];
    if (!mine) return `gives a place for "${c.term.text}", but does not cite that figure of the company`;
    if (!year) return `gives a place without its year. Say "in ${yearOf(mine)}"`;
    const others = besides(mine, usable);
    if (others.length < 3) return `gives a place for "${c.term.text}" among several, but the figures of fewer than three were looked up`;
    if (others.length !== p.size) return `says "of the ${p.size}", but ${others.length} have "${c.term.text}" for that year`;
    if (new Set(others.map((f) => f.currency ?? f.unit)).size > 1) return `gives a place for "${c.term.text}" across two currencies`;
    const place = placeFrom(mine, others, c.low), same = others.filter((f) => shown(f) === shown(mine)).length;
    if (same > 1 !== c.joint || place !== c.place) return `gives ${mine.company!.name} the wrong place for "${c.term.text}": it is number ${place} from the ${c.low ? 'lowest' : 'highest'} of ${others.length}${same > 1 ? ', shared with another' : ''}`;
  }
  return '';
}

/** Every measure in order, written by code, so that a model copies a place and never works one out. */
export function rankingLines(facts: readonly Fact[], lowerIsBetter: (key: string) => boolean, nameOf: (f: Fact) => string, asked: number | null = null): string[] {
  const usable = facts.filter(countable);
  return [...Map.groupBy(usable, (f) => f.metricKeys![0])].flatMap(([key, all]) => {
    const year = yearCompared(asked, all.map(yearOf)), same = all.filter((f) => yearOf(f) === year);
    // Rupees and dollars have no order together.
    if (same.length < 3 || new Set(same.map((f) => f.currency ?? f.unit)).size > 1) return [];
    const low = lowerIsBetter(key), order = [...same].sort((a, b) => (low ? a.value! - b.value! : b.value! - a.value!));
    return [`${key}, year ${year}, ${same.length} compared, ${low ? 'lowest' : 'highest'} first: ${order.map((f) => `${placeFrom(f, same, low)}${same.filter((o) => shown(o) === shown(f)).length > 1 ? ' (shared)' : ''}. ${nameOf(f)} ${displayValue(f.value, f.unit, f.currency)} (${f.id})`).join('; ')}`];
  });
}
