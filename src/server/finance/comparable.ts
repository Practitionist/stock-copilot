import type { MetricPoint } from '../../contracts/company.ts';
import type { StatementLines } from '../../contracts/services.ts';
import type { LineItem } from '../../contracts/metrics.ts';
import { formatNumber, formatPeriod } from '../../lib/format.ts';
import { BALANCES } from '../market/definition-breaks.ts';
import { shiftMonths, toTime } from './periods.ts';

/**
 * Says where two years of one company cannot be compared. A merger looks like growth, and nothing in the figures tells
 * them apart, so the words come from the accounts or a reviewed list. Where neither says anything, a very large jump is
 * pointed at without giving a reason. Pure.
 */
export interface YearBreak {
  /** Last day of the first year that is not like the one before. */ end: string;
  text: string;
  /** Lines it touches. Null for all. */ items: readonly LineItem[] | null;
  /** The other business was in the accounts for only a part of that year, so the year after is not comparable with it either. */ partYear: boolean;
}

/**
 * Sales half as large again, or down by a third, which is the same distance. Of 124 company years we hold, six were beyond
 * it: five of one chip maker, and one merger. Profit moves that much in ordinary years, so it is not judged by its size.
 */
export const LARGE_JUMP = 1.5;

const YEARS: Record<string, { items: readonly LineItem[]; years: number }> = {
  revenue: { items: ['revenue'], years: 1 }, revenue_growth_yoy: { items: ['revenue'], years: 1 }, revenue_cagr_3y: { items: ['revenue'], years: 3 }, revenue_cagr_5y: { items: ['revenue'], years: 5 },
  net_income: { items: ['netIncome'], years: 1 }, profit_growth_yoy: { items: ['netIncome'], years: 1 }, profit_cagr_3y: { items: ['netIncome'], years: 3 }, ocf: { items: ['operatingCashFlow'], years: 1 }, fcf: { items: ['operatingCashFlow', 'capex'], years: 1 },
};
/** An amount says nothing about growth on its own. Beside another year it does. */
export const isGrowth = (key: string): boolean => /growth|cagr/.test(key);
/** Years of 52 or 53 weeks end a few days earlier or later. */
const SLACK_MS = 15 * 86_400_000;
const yearsBefore = (end: string, n: number) => shiftMonths(toTime(end), -12 * n);
const day = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Two year ends whose figures are set against each other, and the lines those figures are made of. */
export interface Compared { items: readonly LineItem[]; from: string; to: string }
/**
 * The one question every caution answers: which breaks lie between the figures that are compared? A balance includes the
 * other business from its first year end on. Only sales, profit and cash of that year hold a part of a year.
 */
export function breaksBetween(breaks: readonly YearBreak[], { items, from, to }: Compared): YearBreak[] {
  const start = toTime(from), flows = items.some((i) => !BALANCES.has(i));
  return breaks.filter((b) => (!b.items || b.items.some((i) => items.includes(i))) && toTime(b.end) <= toTime(to) + SLACK_MS && (toTime(b.end) > start + SLACK_MS || (b.partYear && flows && Math.abs(toTime(b.end) - start) <= SLACK_MS))).sort((a, b) => a.end.localeCompare(b.end));
}

/** A merger we know the day of: the year it falls in, whether or not that year is among those shown. `anyEnd` is the end of any full year. */
export const mergerBreaks = (mergers: readonly { on: string; name: string }[], anyEnd: string | undefined): YearBreak[] => mergers.flatMap((m) => {
  if (!anyEnd) return [];
  const on = toTime(m.on), ends = Array.from({ length: 61 }, (_, i) => shiftMonths(toTime(anyEnd), 12 * (i - 30)));
  const at = ends.find((e) => e >= on), end = at === undefined ? null : new Date(at).toISOString().slice(0, 10);
  return end ? [{ end, text: `Not like for like: ${m.name} added another business to these accounts, so not all of this is growth.`, items: null, partYear: true }] : [];
});

const jumpText = (up: number, end: string) => `Check this: revenue ${up > 0 ? 'rose' : 'fell'} ${formatNumber(Math.abs(up), 0)}% in the year to ${formatPeriod(end)}, which is rare for a whole company. The figures we hold do not say why. Look in the report for a merger, the sale of a business or a new way of counting.`;
/** Very large moves in revenue that no known break explains, from the amounts or the growth among these points. */
function jumps(points: readonly MetricPoint[], known: readonly YearBreak[]): YearBreak[] {
  const annual = points.filter((p) => p.periodType === 'ANNUAL' && p.value !== null), sales = annual.filter((p) => p.key === 'revenue');
  const moves = new Map(annual.filter((p) => p.key === 'revenue_growth_yoy').map((p) => [p.periodEnd.slice(0, 10), p.value!]));
  for (const p of sales) {
    const before = sales.find((q) => Math.abs(toTime(q.periodEnd.slice(0, 10)) - yearsBefore(p.periodEnd.slice(0, 10), 1)) <= SLACK_MS && q.currency === p.currency);
    if (before && before.value! > 0) moves.set(p.periodEnd.slice(0, 10), 100 * (p.value! / before.value! - 1));
  }
  return [...moves].flatMap(([end, up]): YearBreak[] => (up >= 100 * (LARGE_JUMP - 1) || up <= -100 * (1 - 1 / LARGE_JUMP)) && !breaksBetween(known, { items: ['revenue'], from: day(yearsBefore(end, 1)), to: end }).length ? [{ end, text: jumpText(up, end), items: ['revenue'], partYear: false }] : []);
}

/** Adds to each yearly figure the breaks known for its lines, and why it cannot be compared with the years before it, when there is a reason. */
export function withCautions(points: readonly MetricPoint[], known: readonly YearBreak[]): MetricPoint[] {
  const all = [...known, ...jumps(points, known)];
  if (!all.length) return [...points];
  return points.map((p) => {
    const how = YEARS[p.key];
    if (!how || p.periodType !== 'ANNUAL' || p.value === null) return p;
    const own = all.filter((b) => !b.items || b.items.some((i) => how.items.includes(i))), end = p.periodEnd.slice(0, 10);
    const said = breaksBetween(own, { items: how.items, from: day(yearsBefore(end, how.years)), to: end });
    return own.length ? { ...p, breaks: own.map((b) => ({ ...b, items: b.items && [...b.items] })), ...(said.length ? { caution: said.map((b) => b.text).join(' ') } : {}) } : p;
  });
}

/** What a figure compares: growth its own years, always. An amount only says which year it is from. Null for a figure no break is known for. */
export type Used = { breaks: readonly YearBreak[]; items: readonly LineItem[] } & ({ span: { from: string; to: string } } | { at: string });
export function usedBy(p: MetricPoint): Used | null {
  const how = YEARS[p.key], end = p.periodEnd.slice(0, 10);
  if (!how || !p.breaks?.length || p.value === null) return null;
  return { breaks: p.breaks, items: how.items, ...(isGrowth(p.key) ? { span: { from: day(yearsBefore(end, how.years)), to: end } } : { at: end }) };
}
/** What to say when these are used together. Amounts of one measure are compared from the first to the last year used, whatever lies between. */
export function cautionsIn(used: readonly (Used & { measure: string })[]): string[] {
  const spans = used.flatMap((u) => ('span' in u ? [{ ...u, ...u.span }] : []));
  const amounts = [...Map.groupBy(used.flatMap((u) => ('at' in u ? [u] : [])), (u) => u.measure).values()].map((same) => { const ends = same.map((u) => u.at).sort(); return { ...same[0], from: ends[0], to: ends.at(-1)! }; }).filter((u) => u.from < u.to);
  return [...new Set([...spans, ...amounts].flatMap((u) => breaksBetween(u.breaks, u)).map((b) => b.text))];
}
/** The same for figures shown together. Give it only the figures on screen. */
export const cautionsAmong = (points: readonly MetricPoint[]): string[] => cautionsIn(points.flatMap((p) => { const u = usedBy(p); return u ? [{ ...u, measure: `${p.key}|${p.periodType}` }] : []; }));

/** Rows worked out from other lines. */
const MADE_OF: Record<string, readonly LineItem[]> = {
  freeCashFlow: ['operatingCashFlow', 'capex'], operatingExpenses: ['grossProfit', 'ebit'], otherIncome: ['pretaxIncome', 'ebit', 'interestExpense'], otherOwners: ['pretaxIncome', 'taxExpense', 'netIncome'],
  bankOtherIncome: ['revenue', 'netInterestIncome'], bankOtherCosts: ['revenue', 'provisions', 'pretaxIncome'],
};
type Line = Pick<StatementLines, 'periodType' | 'periodEnd' | 'currency' | 'values'>;
/**
 * The same for yearly accounts side by side. `rows` are the lines on screen, and `ends` the years, when not all of `lines`
 * are: a year that is not shown can still tell that the next one jumped.
 */
export function cautionsOfYears(lines: readonly Line[], known: readonly YearBreak[], rows: readonly string[], ends?: readonly string[]): string[] {
  const yearly = lines.filter((l) => l.periodType === 'ANNUAL' && l.currency === lines[0].currency), end = (l: Line) => l.periodEnd.slice(0, 10);
  const all = [...known, ...jumps(yearly.map((l) => ({ key: 'revenue', value: l.values.revenue, periodType: l.periodType, periodEnd: end(l), currency: l.currency, status: 'OK', reason: null, formulaVersion: '', provenance: null })), known)];
  const shown = yearly.filter((l) => !ends || ends.some((e) => e.slice(0, 10) === end(l)));
  return [...new Set(rows.flatMap((row) => {
    const items = MADE_OF[row] ?? [row as LineItem], at = shown.filter((l) => items.some((i) => l.values[i] != null)).map(end).sort();
    return at.length > 1 ? breaksBetween(all, { items, from: at[0], to: at.at(-1)! }) : [];
  }).map((b) => b.text))];
}
