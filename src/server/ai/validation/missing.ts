import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { yearsIn, type CompanySpot } from './comparison.ts';
import type { Fact } from './factsheet.ts';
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
const isOf = (f: Fact, terms: readonly Term[], who: ReadonlySet<string>) => f.metricKeys?.length === 1 && terms.some((t) => t.keys.has(f.metricKeys![0])) && (!who.size || (f.company !== undefined && who.has(f.company.id)));
/** A figure we have of these measures and companies: at that end, or in any period of that kind when no end is named. */
export const holds = (facts: Iterable<Fact>, terms: readonly Term[], who: ReadonlySet<string>, { type }: Span, end?: End): boolean =>
  [...facts].some((f) => f.value !== null && isOf(f, terms, who) && (end ? isAt(f, type, end) : !type || f.periodType === type));

/** The one measure a word stands for. "Net profit" may also colour a sentence about its growth, but by itself it is the amount. Null when it could be several. */
export function measureOf({ keys }: Term): string | null {
  const real = [...keys].filter((k) => METRIC_BY_KEY.has(k)), only = (list: string[]) => { const own = real.filter((k) => list.includes(k)); return own.length === 1 ? own[0] : null; };
  return real.length === 1 ? real[0] : only(['revenue', 'net_income', 'ocf', 'fcf']) ?? only(['revenue_growth_yoy', 'profit_growth_yoy']);
}

type Finder = (text: string) => CompanySpot[];
const sameEnd = (a: End, b: End) => a.year === b.year && a.quarter === b.quarter && (a.month === b.month || a.month === null || b.month === null);
/** Whether `sentence` already says that what `gap` names is missing. */
export function saysTheSame(gap: string, sentence: string, companiesIn: Finder): boolean {
  const [mine, theirs] = [findTerms(gap), findTerms(sentence)], who = companiesIn(gap).map((c) => c.id), there = new Set(companiesIn(sentence).map((c) => c.id)), [a, b] = [spanOf(gap), spanOf(sentence)];
  return mine.length > 0 && mine.every((t) => theirs.some((x) => [...t.keys].some((k) => x.keys.has(k)))) && who.every((id) => there.has(id))
    && (a.ends.length ? a.type === b.type && a.ends.every((e) => b.ends.some((x) => sameEnd(e, x))) : a.type === b.type || (a.type === null && b.type === 'ANNUAL'));
}

/** The notes in a text that says something is missing, each in the words of the gap template. */
export function notesIn(text: string, companiesIn: Finder): string[] {
  return sentencesOf(text).filter((s) => SAYS_MISSING.test(s)).flatMap((s) => {
    const names = [...new Map(companiesIn(s).map((c) => [c.id, c.text.replace(/[’']s$/, '')])).values()], { type, ends } = spanOf(s), when = ends.map((e) => e.text).join(' and ');
    const kind = type === 'QUARTER' && !ends.some((e) => QUARTER.test(e.text)) ? 'Quarterly ' : type === 'ANNUAL' && !ends.length ? 'Annual ' : '';
    return findTerms(s).flatMap((t) => (names.length ? names : ['']).map((who) => `${kind}${t.text}${who ? ` for ${who}` : ''}${when ? ` ${/^(?:for|in|of|from|during)\b/i.test(when) ? '' : 'for '}${when}` : ''} is not in the sources.`));
  });
}
