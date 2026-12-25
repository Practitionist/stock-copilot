import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { yearsIn, type CompanySpot } from './comparison.ts';
import { saysMovement } from './direction.ts';
import type { Fact } from './factsheet.ts';
import { extractNumbers, matchesFact, normaliseText } from './grounding.ts';
import { sentencesOf } from './sentences.ts';
import { findTerms, type Term } from './terms.ts';

/**
 * What a note such as "Net profit for Betasoft for FY2026 is not in the sources" is about: company, measure, kind of period
 * and period. One rule for all notes: they keep these when they are moved or written again, and only a figure of exactly
 * that, or a note about exactly that, takes one away. A figure of another year says nothing about the year that is missing.
 */
/** Any way of saying that a figure is not there. */
export const SAYS_MISSING = /\b(?:not|n['’]t)\s+(?:\w+\s+){0,3}(?:available|in\s+(?:the|our)|given|reported|held|shown|listed|included|provided|have|found)\b|\bunavailable\b|\bmissing\b|\bno\s+(?:\w+\s+){0,4}(?:figure|data|value|number)s?\b|\bcannot\s+be\s+(?:checked|answered|given|confirmed)\b/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], MONTH = `(?:${MONTHS.join('|')})[a-z]*`;
export const PERIOD = new RegExp(`\\s*\\b(?:(?:for|in|of|from|during)\\s+)?(?:the\\s+)?(?:(?:financial\\s+|full\\s+)?(?:years?|quarters?|three\\s+months|period)\\s+)?(?:(?:to|ended|ending)\\s+)?(?:q[1-4]\\s*(?:of\\s+)?)?(?:(?:\\d{1,2}\\s+)?${MONTH}\\s+)?(?:fy\\s?'?(?:20)?\\d\\d(?:[-–/]\\d\\d)?|20\\d\\d(?:[-–/]\\d\\d)?)\\b`, 'gi');
export const QUARTER = /\bquarter|\bthree\s+months\b|\bq[1-4]\b/i;

export interface End { text: string; year: number; month: number | null; quarter: number | null }
export interface Span { type: 'ANNUAL' | 'QUARTER' | null; ends: End[] }
/** A year by itself is a whole year. Without a word about it, any kind of period may be meant. */
export function spanOf(text: string): Span {
  const ends = (text.match(PERIOD) ?? []).flatMap((m): End[] => { const [year] = yearsIn(m), month = new RegExp(`\\b${MONTH}\\b`, 'i').exec(m)?.[0].slice(0, 3).toLowerCase(), q = /\bq([1-4])/i.exec(m); return year === undefined ? [] : [{ text: m.trim(), year, month: month ? MONTHS.indexOf(month) + 1 : null, quarter: q ? Number(q[1]) : null }]; });
  return { type: QUARTER.test(text) ? 'QUARTER' : ends.length || /\bannual|\byearly\b|\bfull[- ]year\b/i.test(text) ? 'ANNUAL' : null, ends };
}
/** Whether a figure, or the lack of one, is of this very period. A named quarter is only sure in India, where every year ends in March. */
export function isAt(f: Fact, type: Span['type'], end: End): boolean {
  if (!f.periodEnd || (type && f.periodType !== type)) return false;
  const [year, month] = f.periodEnd.split('-').map(Number);
  if (end.quarter !== null) return f.company?.country === 'IN' && month === [6, 9, 12, 3][end.quarter - 1] && year === (end.quarter === 4 ? end.year : end.year - 1);
  return year === end.year && (end.month === null ? type !== 'QUARTER' : month === end.month);
}
/** The one measure a word stands for. "Net profit" may also colour a sentence about its growth, but by itself it is the amount. Null when it could be several. */
export function measureOf({ keys }: Term): string | null {
  const real = [...keys].filter((k) => METRIC_BY_KEY.has(k)), only = (list: string[]) => { const own = real.filter((k) => list.includes(k)); return own.length === 1 ? own[0] : null; };
  return real.length === 1 ? real[0] : only(['revenue', 'net_income', 'ocf', 'fcf']) ?? only(['revenue_growth_yoy', 'profit_growth_yoy']);
}

type Finder = (text: string) => CompanySpot[];
/** One measure as one part of a sentence speaks of it: whose, of when, and whether it is said to be missing. */
export interface Clause { text: string; term: Term; key: string | null; who: { id: string; name: string }[]; span: Span; missing: boolean }
const BREAK = /[;,](?=\s)|\b(?:and|or|but|while|whereas|although|though)\b/gi, PREDICATE = /\b(?:is|are|was|were|has|have|had)\b|\d\s?%|[₹$]\s?\d/i;
/**
 * "Net profit for A for FY2024 and ROCE for B for FY2025 are missing" speaks of two things, not of four. A sentence is cut
 * only where both sides name a measure. A side that names no company or period, or has no verb, shares that of its neighbour.
 */
export function clausesOf(sentence: string, companiesIn: Finder): Clause[] {
  const terms = findTerms(sentence), parts: { start: number; end: number }[] = [];
  let start = 0;
  for (const m of sentence.matchAll(BREAK)) {
    const next = m.index + m[0].length, inside = [...terms, ...companiesIn(sentence)].some((t) => m.index >= t.start && m.index < t.end);
    if (inside || !terms.some((t) => t.start >= start && t.end <= m.index) || !terms.some((t) => t.start >= next)) continue;
    // "A and B's margin": what stands between here and the next measure belongs to it only when the next cut comes after it.
    const upTo = [...sentence.slice(next).matchAll(BREAK)][0]?.index ?? Infinity;
    if (!terms.some((t) => t.start >= next && t.end <= next + upTo)) continue;
    parts.push({ start, end: m.index }); start = next;
  }
  parts.push({ start, end: sentence.length });
  const own = parts.map((p) => { const text = sentence.slice(p.start, p.end), span = spanOf(text); return { text, terms: terms.filter((t) => t.start >= p.start && t.end <= p.end), who: [...new Map(companiesIn(text).map((c) => [c.id, { id: c.id, name: c.text.replace(/[’']s?$/, '') }])).values()], span: span.type ? span : null, missing: SAYS_MISSING.test(text) ? true : PREDICATE.test(text) || text.split(/\P{L}+/u).some(saysMovement) ? false : null }; });
  type Part = (typeof own)[number];
  const near = <T>(i: number, of: (p: Part) => T | null, order: 'before' | 'after'): T | null => { const [a, b] = [own.slice(0, i).reverse(), own.slice(i + 1)]; for (const p of order === 'before' ? [own[i], ...a, ...b] : [own[i], ...b, ...a]) { const v = of(p); if (v !== null) return v; } return null; };
  return own.flatMap((p, i) => {
    const shared = { text: p.text, who: near(i, (x) => (x.who.length ? x.who : null), 'before') ?? [], span: near(i, (x) => x.span, 'before') ?? { type: null, ends: [] }, missing: near(i, (x) => x.missing, 'after') ?? false };
    return p.terms.map((term) => ({ ...shared, term, key: measureOf(term) }));
  });
}
const isWho = ({ who }: Clause, f: Fact) => !who.length || who.some((w) => w.id === f.company?.id);
/** Whether a figure, or the lack of one, is exactly what the clause speaks of. */
export const isIt = (c: Clause, f: Fact): boolean => f.metricKeys?.length === 1 && (c.key ? f.metricKeys[0] === c.key : c.term.keys.has(f.metricKeys[0])) && isWho(c, f) && (c.span.ends.length ? c.span.ends.some((e) => isAt(f, c.span.type, e)) : !c.span.type || f.periodType === c.span.type);
/** A figure we have of it: at that end, or in any of its periods. */
export const holds = (facts: Iterable<Fact>, c: Clause, end?: End): boolean => [...facts].some((f) => f.value !== null && isIt(end ? { ...c, span: { ...c.span, ends: [end] } } : c, f));
/** Whether a text gives this figure, or says that it is missing. The same number for another measure or company is another figure. */
export const gives = (text: string, f: Fact, companiesIn: Finder): boolean => sentencesOf(text).some((s) => {
  const stated = (t: string) => f.value !== null && extractNumbers(normaliseText(t)).some((n) => n.context === 'value' && matchesFact({ ...n, claimedSign: 0 }, f)), clauses = clausesOf(s, companiesIn);
  return clauses.length ? clauses.some((c) => (f.value === null ? c.missing && isIt(c, f) : stated(c.text) && isWho(c, f) && f.metricKeys?.some((k) => c.term.keys.has(k)))) : stated(s);
});

const sameEnd = (a: End, b: End) => a.year === b.year && a.quarter === b.quarter && (a.month === b.month || a.month === null || b.month === null);
const within = (a: Clause, b: Clause) => (a.key && b.key ? a.key === b.key : [...a.term.keys].some((k) => b.term.keys.has(k))) && a.who.every((w) => b.who.some((x) => x.id === w.id))
  && (a.span.type === b.span.type || (a.span.type === null && b.span.type === 'ANNUAL')) && a.span.ends.every((e) => b.span.ends.some((x) => sameEnd(e, x)));
/** Whether `sentence` already says that all `gap` names is missing. */
export const saysTheSame = (gap: string, sentence: string, companiesIn: Finder): boolean => { const [mine, theirs] = [clausesOf(gap, companiesIn), clausesOf(sentence, companiesIn)]; return mine.length > 0 && mine.every((a) => theirs.some((b) => within(a, b))); };

/** What a text says is missing, each thing in the words of the gap template. */
export const notesIn = (text: string, companiesIn: Finder): string[] => sentencesOf(text).filter((s) => SAYS_MISSING.test(s)).flatMap((s) => clausesOf(s, companiesIn).filter((c) => c.missing).flatMap(({ term, who, span: { type, ends } }) => {
  const when = ends.map((e) => e.text).join(' and ');
  const kind = type === 'QUARTER' && !ends.some((e) => QUARTER.test(e.text)) ? 'Quarterly ' : type === 'ANNUAL' && !ends.length ? 'Annual ' : '';
  return (who.length ? who.map((w) => w.name) : ['']).map((name) => `${kind}${term.text}${name ? ` for ${name}` : ''}${when ? ` ${/^(?:for|in|of|from|during)\b/i.test(when) ? '' : 'for '}${when}` : ''} is not in the sources.`);
}));
