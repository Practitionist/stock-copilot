/** The browsing page's choices and the few things it derives for display. Pure. */
import type { ChartColor } from '../../components/charts/types';

export interface View { q: string; market: 'IN' | 'US' | null; banks: boolean; withData: boolean; page: number }
export type Query = Partial<Record<'q' | 'market' | 'kind' | 'data' | 'page', string | string[]>>;

export function parseView(query: Query): View {
  const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
  const market = one(query.market);
  return {
    q: one(query.q).trim().slice(0, 80),
    market: market === 'IN' || market === 'US' ? market : null,
    banks: one(query.kind) === 'banks',
    withData: one(query.data) !== 'all',
    page: Math.min(Math.max(Number.parseInt(one(query.page) || '1', 10) || 1, 1), 2000),
  };
}

export function hrefFor(v: Partial<View>): string {
  const p = new URLSearchParams();
  if (v.q) p.set('q', v.q);
  if (v.market) p.set('market', v.market);
  if (v.banks) p.set('kind', 'banks');
  if (v.withData === false) p.set('data', 'all');
  if (v.page && v.page > 1) p.set('page', String(v.page));
  return `/companies${p.size ? `?${p}` : ''}`;
}

/** Fixed per sector, and kept off blue and orange, which mean revenue and profit on these pages. */
const SECTOR_COLORS: Record<string, ChartColor> = { Technology: 6, Financials: 4, Retail: 7, 'Health care': 3, 'Food, drink and tobacco': 5 };
export const NO_SECTOR = 'Sector not recorded';
export const sectorColor = (sector: string | null): ChartColor => (sector ? SECTOR_COLORS[sector] : undefined) ?? 'mute';

/** Keeps the order the rows arrive in, inside each sector and between sectors. */
export function bySector<T extends { sector: string | null }>(rows: readonly T[]): { sector: string; rows: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = row.sector ?? NO_SECTOR;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups].map(([sector, mine]) => ({ sector, rows: mine }));
}

/** Where the figures came from, in a few words. */
export function figuresFrom(source: string): string {
  if (source.startsWith('sec-edgar')) return 'US company filings (SEC)';
  const form = /Form 20-F\), (.+?) accounts/.exec(source);
  return form ? `US annual report (20-F), ${form[1]}` : source;
}

export interface YearLine { periodEnd: string; currency: string; revenue: number | null; netIncome: number | null; breaks: readonly string[] }
export interface Trend { values: (number | null)[]; latest: number | null }

/**
 * One value a year, oldest first. A missing year stays empty rather than closing up, and years in another
 * currency or before a change of definition are left empty so the line never joins unlike figures.
 */
export function annualTrend(lines: readonly YearLine[], key: 'revenue' | 'netIncome', limit = 6): Trend {
  const sorted = [...lines].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  const newest = sorted.at(-1);
  if (!newest) return { values: [], latest: null };
  const year = (l: YearLine) => Math.round(Date.parse(l.periodEnd) / (365.25 * 86_400_000));
  const slots = new Map(sorted.map((l) => [year(l), l]));
  const last = year(newest);
  const first = Math.max(year(sorted[0]!), last - limit + 1);
  const span = Array.from({ length: last - first + 1 }, (_, i) => slots.get(first + i));
  const cut = span.findLastIndex((l) => l?.breaks.includes(key));
  const values = span.map((l, i) => (l && l.currency === newest.currency && i >= cut ? l[key] : null));
  return { values, latest: values.at(-1) ?? null };
}
