import type { MetricPoint } from '../../contracts/company.ts';
import type { StatementLines } from '../../contracts/services.ts';
import type { LineItem } from '../../contracts/metrics.ts';
import { formatNumber, formatPeriod } from '../../lib/format.ts';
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

const YEARS: Record<string, { item: LineItem; years: number }> = {
  revenue: { item: 'revenue', years: 1 }, revenue_growth_yoy: { item: 'revenue', years: 1 }, revenue_cagr_3y: { item: 'revenue', years: 3 }, revenue_cagr_5y: { item: 'revenue', years: 5 },
  net_income: { item: 'netIncome', years: 1 }, profit_growth_yoy: { item: 'netIncome', years: 1 }, profit_cagr_3y: { item: 'netIncome', years: 3 }, ocf: { item: 'operatingCashFlow', years: 1 }, fcf: { item: 'operatingCashFlow', years: 1 },
};
/** An amount says nothing about growth on its own. Beside the year before it does. */
export const isGrowth = (key: string): boolean => /growth|cagr/.test(key);
/** Years of 52 or 53 weeks end a few days earlier or later. */
const SLACK_MS = 15 * 86_400_000;
const yearsBefore = (end: string, n: number) => shiftMonths(toTime(end), -12 * n);

/** The first break between this year and the one `years` before it. */
function crossed(breaks: readonly YearBreak[], item: LineItem, end: string, years: number): YearBreak | null {
  const to = toTime(end) + SLACK_MS, from = yearsBefore(end, years);
  return breaks.find((b) => (!b.items || b.items.includes(item)) && toTime(b.end) <= to && (toTime(b.end) > from + SLACK_MS || (b.partYear && Math.abs(toTime(b.end) - from) <= SLACK_MS))) ?? null;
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
  return [...moves].flatMap(([end, up]): YearBreak[] => (up >= 100 * (LARGE_JUMP - 1) || up <= -100 * (1 - 1 / LARGE_JUMP)) && !crossed(known, 'revenue', end, 1) ? [{ end, text: jumpText(up, end), items: ['revenue'], partYear: false }] : []);
}

/** Adds to each figure the reason why it cannot be compared with the years before it, when there is one. Yearly figures only. */
export function withCautions(points: readonly MetricPoint[], known: readonly YearBreak[]): MetricPoint[] {
  const all = [...known, ...jumps(points, known)];
  if (!all.length) return [...points];
  return points.map((p) => {
    const how = YEARS[p.key], hit = how && p.periodType === 'ANNUAL' && p.value !== null ? crossed(all, how.item, p.periodEnd.slice(0, 10), how.years) : null;
    return hit ? { ...p, caution: hit.text } : p;
  });
}

/** What to say under figures shown together: a growth figure speaks for itself, an amount only when an earlier year is there to compare it with. */
export function cautionsAmong(points: readonly MetricPoint[]): string[] {
  return [...new Set(points.filter((p) => p.caution && (isGrowth(p.key) || points.some((q) => q.key === p.key && q.periodType === p.periodType && q.value !== null && q.periodEnd < p.periodEnd))).map((p) => p.caution!))];
}

/** The same for whole statements, where sales and profit of several years stand side by side. */
export function cautionsOfYears(lines: readonly Pick<StatementLines, 'periodType' | 'periodEnd' | 'currency' | 'values'>[], known: readonly YearBreak[]): string[] {
  return cautionsAmong(withCautions(lines.flatMap((l) => ([['revenue', l.values.revenue], ['net_income', l.values.netIncome]] as const).map(([key, value]): MetricPoint => ({ key, value, periodType: l.periodType, periodEnd: l.periodEnd.slice(0, 10), currency: l.currency, status: 'OK', reason: null, formulaVersion: '', provenance: null }))), known));
}
