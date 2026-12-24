import { fromMetrics } from '../../components/charts/from-metrics.ts';
import type { ChartColor, Series } from '../../components/charts/types.ts';
import type { MetricPoint, MetricSeries } from '../../contracts/company.ts';
import type { MetricUnit } from '../../contracts/metrics.ts';
import type { StatementLineKey, StatementLines } from '../../contracts/services.ts';
import type { Citation } from '../../contracts/common.ts';
import { formatMetric, formatPeriod } from '../../lib/format.ts';

export type PeriodType = 'ANNUAL' | 'QUARTER';
/** One colour per measure on every tile and chart, so a reader learns it once. */
export const COLORS: Readonly<Record<string, ChartColor>> = {
  revenue: 1, net_income: 2, ocf: 3, fcf: 3, gross_margin: 4, operating_margin: 1, net_margin: 2, roce: 5, roe: 6, roa: 7, debt_to_equity: 7, interest_cover: 7,
  interestIncome: 1, interestExpense: 7, netInterestIncome: 3, deposits: 6, casaDeposits: 3, otherDeposits: 6, loans: 4, casa: 3, gross_npa: 7,
};
export const metricOf = (metrics: readonly MetricSeries[], key: string): MetricSeries | undefined => metrics.find((m) => m.definition.key === key);

/** Lines of the accounts in the shape of a metric, so gaps, currencies and tiles behave the same way for both. */
export function lineMetric(lines: readonly StatementLines[], key: StatementLineKey | 'otherDeposits', label: string, plain: string, higherIsBetter: boolean | null = null, value: (l: StatementLines) => number | null = (l) => l.values[key as StatementLineKey]): MetricSeries {
  const history = lines.map((l): MetricPoint => {
    const v = value(l);
    return { key, periodType: l.periodType, periodEnd: l.periodEnd, value: v, currency: l.currency, status: v === null ? 'INSUFFICIENT_DATA' : 'OK', reason: v === null ? 'The data we read for this period does not include this line.' : null, formulaVersion: 'reported', provenance: l.provenance };
  });
  return { definition: { key, label, plain, unit: 'currency' as MetricUnit, group: 'growth', appliesTo: [], higherIsBetter }, latest: history.find((p) => p.periodType === 'ANNUAL') ?? null, history };
}
/** Loans before or after money set aside: the kind reported in the newest period, used for every period so the two never mix. */
export const loanItem = (lines: readonly StatementLines[]): 'grossAdvances' | 'netAdvances' => (lines[0]?.values.grossAdvances != null ? 'grossAdvances' : 'netAdvances');
/** Deposits that are not in current or savings accounts. Null unless both parts are reported. */
export const otherDeposits = (l: StatementLines): number | null => (l.values.deposits === null || l.values.casaDeposits === null ? null : l.values.deposits - l.values.casaDeposits);

export type ChartFigures = ReturnType<typeof fromMetrics>;
export const pick = (metrics: readonly MetricSeries[], keys: readonly string[], periodType: PeriodType, limit?: number): ChartFigures => fromMetrics({ series: metrics, keys, periodType, colors: COLORS, limit });
export const valuesOf = (c: ChartFigures, key: string): Series['values'] => c.series.find((s) => s.id === key)?.values ?? [];
export const hasValues = (c: ChartFigures, key: string, atLeast = 2): boolean => valuesOf(c, key).filter((v) => v !== null).length >= atLeast;

/** Marks where a line of the accounts changed meaning, so a chart does not join the two parts. */
export function withBreaks(c: ChartFigures, lines: readonly StatementLines[], key: string, item: string = key): ChartFigures {
  const labels = lines.filter((l) => (l.breaks as readonly string[]).includes(item)).map((l) => formatPeriod(l.periodEnd));
  if (labels.length === 0) return c;
  const at = c.periods.flatMap((p, i) => (labels.some((m) => p.label.endsWith(m)) ? [i] : []));
  return { ...c, series: c.series.map((s) => (s.id === key ? { ...s, breaks: at } : s)) };
}

/** Measures that describe one quarter, or the balance on its last day. On quarterly rows every other measure covers the last 12 months. */
const SINGLE_PERIOD: ReadonlySet<string> = new Set(['revenue', 'net_income', 'revenue_growth_yoy', 'profit_growth_yoy', 'gross_margin', 'operating_margin', 'net_margin', 'ocf', 'fcf', 'debt_to_equity', 'current_ratio', 'gross_npa', 'net_npa', 'provision_coverage', 'capital_adequacy', 'casa', 'promoter_holding', 'promoter_pledge']);
export const coversTwelveMonths = (key: string): boolean => !SINGLE_PERIOD.has(key);
/** "Year to Mar 2026", "Quarter to Jun 2026" or "12 months to Jun 2026", whichever the figure covers. */
export const spanOf = (p: Pick<MetricPoint, 'key' | 'periodType' | 'periodEnd'>): string => `${p.periodType === 'ANNUAL' ? 'Year' : coversTwelveMonths(p.key) ? '12 months' : 'Quarter'} to ${formatPeriod(p.periodEnd)}`;
/** Renames the periods of a quarterly chart whose measures cover the last 12 months. */
export const asTwelveMonths = (c: ChartFigures, periodType: PeriodType): ChartFigures => (periodType === 'ANNUAL' ? c : { ...c, periods: c.periods.map((p) => ({ ...p, label: p.label.replace('Quarter to', '12 months to') })) });

/** The newest figure of either kind. The yearly one wins when a quarter ends on the same day, as in the red-flag rules. */
export function newestPoint(s: MetricSeries | undefined): MetricPoint | null {
  const known = (s?.history ?? []).filter((p) => p.value !== null).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd) || a.periodType.localeCompare(b.periodType));
  return known[0] ?? null;
}

/** Same age limit as the red-flag rules: an older reading is history, and must not be shown as today's result. */
const CURRENT_WITHIN_MS = 380 * 86_400_000;
export function currentPoint(metrics: readonly MetricSeries[], key: string): MetricPoint | null {
  const point = newestPoint(metricOf(metrics, key));
  const newest = Math.max(...metrics.flatMap((m) => m.history.map((p) => Date.parse(p.periodEnd))));
  return point && newest - Date.parse(point.periodEnd) <= CURRENT_WITHIN_MS ? point : null;
}

/** A figure as evidence, with the filing it came from. */
export function factFrom(series: MetricSeries | undefined, which: 'first' | 'last', from: string | undefined, id: string): Extract<Citation, { type: 'fact' }> | null {
  const annual = (series?.history ?? []).filter((p) => p.periodType === 'ANNUAL' && p.value !== null && p.provenance && (!from || p.periodEnd >= from)).sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  const p = which === 'first' ? annual[0] : annual.at(-1);
  if (!series || !p?.provenance) return null;
  return { type: 'fact', id, label: `${series.definition.label}, year to ${formatPeriod(p.periodEnd)}`, display: formatMetric(p, series.definition.unit), formulaVersion: p.formulaVersion === 'reported' ? null : p.formulaVersion, provenance: p.provenance };
}
