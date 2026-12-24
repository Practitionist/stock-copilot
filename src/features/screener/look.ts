import { z } from 'zod';
import { isMetricKey, METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { amountCurrency, type ScreenQuery } from '../../contracts/screener.ts';

/** How the results are shown. It lives in the address and is stored with a saved screen, beside the filters. */
const key = z.string().refine(isMetricKey);
export const lookSchema = z.object({
  view: z.enum(['list', 'heatmap', 'scatter']).catch('list').default('list'),
  /** Measures the person added to the ones they filter on. */
  measures: z.array(key).max(8).catch([]).default([]),
  x: key.optional().catch(undefined), y: key.optional().catch(undefined),
});
export type Look = z.infer<typeof lookSchema>;
export type ScreenView = Look['view'];
export const PLAIN_LOOK: Look = { view: 'list', measures: [] };
export const VIEWS: Record<ScreenView, string> = { list: 'List', heatmap: 'Heatmap', scatter: 'Scatter' };

/** They apply to every kind of company, so a bank and a factory both have a figure. */
export const DEFAULT_MEASURES = ['revenue_growth_yoy', 'net_margin', 'roe'] as const;
const HEAT_DEFAULTS = [...DEFAULT_MEASURES, 'roa', 'operating_margin', 'debt_to_equity'] as const;
export const MAX_HEAT = 8;

const isAmount = (k: string) => METRIC_BY_KEY.get(k)?.unit === 'currency';
/** Rupees and dollars never share an axis, so an amount needs one currency. */
export const canPlot = (k: string, q: Pick<ScreenQuery, 'country' | 'currency'>): boolean => amountCurrency(q) !== null || !isAmount(k);
const usedBy = (q: ScreenQuery) => [...new Set([...q.filters.map((f) => f.metricKey), ...(q.sort ? [q.sort.metricKey] : [])])];

export function columnsFor(q: ScreenQuery, look: Look): string[] {
  const used = usedBy(q);
  if (look.view !== 'heatmap') return used.length ? used : [...DEFAULT_MEASURES];
  const own = [...new Set([...used, ...look.measures])];
  const all = look.measures.length ? own : [...new Set([...own, ...HEAT_DEFAULTS])].slice(0, Math.max(own.length, HEAT_DEFAULTS.length));
  return all.filter((k) => canPlot(k, q)).slice(0, MAX_HEAT);
}
/** The two measures of the scatter: the ones chosen, then the ones filtered on, then two every company has. */
export function axesFor(q: ScreenQuery, look: Look): { x: string; y: string } {
  const pool = [...new Set([...usedBy(q), 'revenue_growth_yoy', 'roe', 'net_margin'])].filter((k) => canPlot(k, q));
  const ok = (k: string | undefined) => (k && canPlot(k, q) ? k : undefined);
  const x = ok(look.x) ?? pool.find((k) => k !== look.y)!;
  return { x, y: ok(look.y) ?? pool.find((k) => k !== x)! };
}

const median = (values: readonly number[]): number => { const s = [...values].sort((a, b) => a - b), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
/** Fewer than this and a middle says nothing about the group. */
export const GROUP_MIN = 3;
export const NO_SECTOR = 'Sector not known';
export interface Middle { value: number; count: number }
/** The middle of each sector for each measure, over every match, not only the page on screen. */
export function sectorMiddles(rows: readonly { sector: string | null; values: Readonly<Record<string, number | null>> }[], keys: readonly string[]): Map<string, Record<string, Middle | null>> {
  const groups = Map.groupBy(rows, (r) => r.sector ?? NO_SECTOR);
  return new Map([...groups].map(([sector, mine]) => [sector, Object.fromEntries(keys.map((k) => {
    const known = mine.flatMap((r) => r.values[k] ?? []);
    return [k, known.length >= GROUP_MIN ? { value: median(known), count: known.length } : null];
  }))]));
}

/** One very large value would turn every other bar into a sliver, so the scale stops a little above the rest. */
export function barCap(values: readonly (number | null)[]): number | undefined {
  const known = values.flatMap((v) => (v !== null && v > 0 ? [v] : [])).sort((a, b) => a - b);
  if (known.length < 4) return undefined;
  const near = known[Math.floor((known.length - 1) * 0.85)];
  return known.at(-1)! > near * 2.5 ? near * 1.25 : undefined;
}

export interface Spot { id: string; label: string; x: number | null; y: number | null; group?: number }
/** On a crowded chart a few extreme companies would press the rest into one corner. They are set aside and named. */
export function setAside<T extends Spot>(points: readonly T[]): { near: T[]; far: T[] } {
  const placed = points.filter((p) => p.x !== null && p.y !== null);
  if (placed.length < 40) return { near: [...points], far: [] };
  const fence = (axis: 'x' | 'y') => {
    const s = placed.map((p) => p[axis]!).sort((a, b) => a - b);
    const [q1, q3] = [s[Math.floor(s.length * 0.25)], s[Math.floor(s.length * 0.75)]];
    const room = 4 * (q3 - q1 || Math.abs(q3) || 1);
    return [q1 - room, q3 + room] as const;
  };
  const [fx, fy] = [fence('x'), fence('y')];
  const isFar = (p: T) => p.x !== null && p.y !== null && (p.x < fx[0] || p.x > fx[1] || p.y < fy[0] || p.y > fy[1]);
  return { near: points.filter((p) => !isFar(p)), far: points.filter(isFar) };
}

/** Latest figures of every covered company for the measures being filtered on, so counting needs no trip while typing. */
export interface ConditionFigures { companies: { id: string; country: 'IN' | 'US'; sector: string | null }[]; values: Record<string, Record<string, number>>; /** By company, for amounts: the currency of its accounts. */ currencies: Record<string, string> }
export interface Kept { kept: number; /** Companies in the market and sectors chosen. */ of: number; missing: number; /** They have the figures, but in another currency than the amount. */ otherCurrency: number }
const TEST = { GTE: (v: number, l: number) => v >= l, LTE: (v: number, l: number) => v <= l, GT: (v: number, l: number) => v > l, LT: (v: number, l: number) => v < l };
/** How many companies a set of conditions keeps, by the same rule as the search. Null until the figures are here. */
export function countKept(figures: ConditionFigures, scope: Pick<ScreenQuery, 'country' | 'currency' | 'sectors'>, filters: ScreenQuery['filters']): Kept | null {
  if (filters.some((f) => !figures.values[f.metricKey])) return null;
  const inScope = figures.companies.filter((c) => (scope.country === 'ALL' || c.country === scope.country) && (scope.sectors.length === 0 || (c.sector !== null && scope.sectors.includes(c.sector))));
  const currency = amountCurrency(scope);
  let kept = 0, missing = 0, otherCurrency = 0;
  for (const { id } of inScope) {
    const values = filters.map((f) => figures.values[f.metricKey][id]);
    if (values.some((v) => v === undefined)) missing += 1;
    // Zero is the same in every currency.
    else if (filters.some((f) => isAmount(f.metricKey) && f.value !== 0 && figures.currencies[id] !== currency)) otherCurrency += 1;
    else if (filters.every((f, i) => TEST[f.operator](values[i], f.value))) kept += 1;
  }
  return { kept, of: inScope.length, missing, otherCurrency };
}
