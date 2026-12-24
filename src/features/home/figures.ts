import { fromMetrics } from '../../components/charts/from-metrics.ts';
import type { Limit } from '../../components/charts/geometry/scale.ts';
import type { ChartSource, ChartTable, CurrencyCode, Period, Series } from '../../components/charts/types.ts';
import { amount } from '../../components/charts/amount.ts';
import type { MetricSeries } from '../../contracts/company.ts';
import { METRIC_BY_KEY, type MetricUnit } from '../../contracts/metrics.ts';
import type { ClaimView } from '../../contracts/thesis.ts';
import { currencyInText } from '../../server/thesis/check.ts';
import { asTwelveMonths, coversTwelveMonths } from '../company/figures.ts';

/** How the business did, not how its share price did. Revenue is colour 1 and profit colour 2, as on the company page. */
export const TREND_KEYS = ['revenue', 'net_income'] as const;
const YEARS = 6;

export interface Trend { periods: Period[]; series: Series[]; currency?: CurrencyCode }
/** Yearly revenue and net profit, or null when we hold neither. */
export function trendOf(metrics: readonly MetricSeries[]): Trend | null {
  const c = fromMetrics({ series: metrics, keys: TREND_KEYS, periodType: 'ANNUAL', colors: { revenue: 1, net_income: 2 }, limit: YEARS });
  return c.series.some((s) => s.values.some((v) => v !== null)) ? { periods: c.periods, series: c.series, currency: c.currency } : null;
}

/** Every company's yearly figures in one table: the table view of all the small trend lines on a screen. */
export function trendTable(caption: string, companies: readonly { name: string; trend: Trend | null }[]): ChartTable {
  const years = [...new Set(companies.flatMap((c) => c.trend?.periods.map((p) => p.short) ?? []))].sort().reverse();
  return {
    caption,
    columns: ['Company and figure', ...years],
    rows: companies.flatMap(({ name, trend }) => (trend?.series ?? []).map((s) => ({
      label: `${name}: ${s.name.toLowerCase()}`,
      cells: years.map((year) => {
        const i = trend!.periods.findIndex((p) => p.short === year);
        return { text: amount(s.values[i], 'currency', trend!.currency), raw: s.values[i] ?? null, reason: i < 0 ? 'We hold no report for this year.' : s.reasons?.[i] };
      }),
    }))),
  };
}

export type CheckedReason = Pick<ClaimView, 'text' | 'kind' | 'metricKey' | 'operator' | 'threshold' | 'periodType'>;
export interface ReasonFigures { periods: Period[]; series: Series; unit: MetricUnit; currency?: CurrencyCode; limit: Limit; source: ChartSource; label: string }
/**
 * The figures behind one reason and the person's own limit. Null when there is nothing honest to draw: a reason in
 * words, fewer than two readings, or a limit written in another currency than the accounts.
 */
export function reasonFigures(claim: CheckedReason, metrics: readonly MetricSeries[]): ReasonFigures | null {
  const definition = claim.metricKey ? METRIC_BY_KEY.get(claim.metricKey) : undefined;
  if (claim.kind !== 'METRIC' || !definition || claim.threshold === null || !claim.operator) return null;
  const periodType = claim.periodType ?? 'ANNUAL';
  let c = fromMetrics({ series: metrics, keys: [definition.key], periodType, limit: 8 });
  if (coversTwelveMonths(definition.key)) c = asTwelveMonths(c, periodType);
  const series = c.series[0];
  if (!series || series.values.filter((v) => v !== null).length < 2) return null;
  const written = definition.unit === 'currency' ? currencyInText(claim.text) : null;
  if (definition.unit === 'currency' && (!c.currency || (written && written !== c.currency))) return null;
  const above = claim.operator === 'GTE' || claim.operator === 'GT';
  return { periods: c.periods, series: { ...series, color: 1 }, unit: definition.unit, currency: c.currency, source: c.source, label: definition.label, limit: { value: claim.threshold, holds: above ? 'above' : 'below', strict: claim.operator === 'GT' || claim.operator === 'LT', label: 'Your limit' } };
}

/** The reason that changed a thesis and can be drawn: a broken one first, then a weakening one. */
export const chartableCause = <T extends CheckedReason & { status: ClaimView['status'] }>(claims: readonly T[]): T | null =>
  claims.find((c) => c.status === 'BROKEN' && c.kind === 'METRIC') ?? claims.find((c) => c.status === 'WEAKENING' && c.kind === 'METRIC') ?? null;
