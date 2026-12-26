import type { MetricPoint, MetricSeries } from '@/contracts';
import { formatPeriod } from '@/lib/format';
import type { ChartColor, ChartSource, CurrencyCode, Period, Series } from './types';

const DAY = 86_400_000;
const NO_REPORT = 'We hold no report for this period.';

/**
 * Lines metrics up on one set of periods. If a report is missing in the middle, its place is kept and left empty,
 * so a chart never closes up a gap in time.
 */
export function fromMetrics(input: { series: readonly MetricSeries[]; periodType: 'ANNUAL' | 'QUARTER'; keys?: readonly string[]; colors?: Readonly<Record<string, ChartColor>>; limit?: number }): { periods: Period[]; /** Last day of each period. Null for one we hold no report for. */ ends: (string | null)[]; series: Series[]; source: ChartSource; currency?: CurrencyCode } {
  const { periodType, limit = periodType === 'ANNUAL' ? 8 : 12 } = input;
  const chosen = (input.keys ?? input.series.map((s) => s.definition.key)).flatMap((k) => input.series.find((s) => s.definition.key === k) ?? []);
  const at = (s: MetricSeries, end: string): MetricPoint | undefined => s.history.find((p) => p.periodType === periodType && p.periodEnd.slice(0, 10) === end);
  const ends = [...new Set(chosen.flatMap((s) => s.history.filter((p) => p.periodType === periodType).map((p) => p.periodEnd.slice(0, 10))))].sort();
  const step = periodType === 'ANNUAL' ? 365.25 : 91.3;
  const slots: (string | { near: string })[] = [];
  ends.forEach((end, i) => {
    const before = ends[i - 1];
    const skipped = before ? Math.round((Date.parse(end) - Date.parse(before)) / DAY / step) - 1 : 0;
    for (let k = 1; k <= skipped; k += 1) slots.push({ near: new Date(Date.parse(before!) + k * step * DAY).toISOString().slice(0, 10) });
    slots.push(end);
  });
  const kept = slots.slice(-limit);
  const name = (end: string): Period => {
    const month = formatPeriod(end);
    return periodType === 'ANNUAL' ? { label: `Year to ${month}`, short: month.slice(-4) } : { label: `Quarter to ${month}`, short: month };
  };
  const newest = chosen.flatMap((s) => s.history.filter((p) => p.periodType === periodType && p.provenance)).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0];
  // The accounts' currency, which can differ from the share's. One axis has one currency: anything else is left out, with the reason.
  const code = chosen.flatMap((s) => s.history).filter((p) => p.periodType === periodType && p.currency).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0]?.currency;
  const point = (s: MetricSeries, slot: string | { near: string }): { value: number | null; reason: string | null } => {
    const p = typeof slot === 'string' ? at(s, slot) : undefined;
    if (p?.value == null) return { value: null, reason: p?.reason ?? NO_REPORT };
    return p.currency && p.currency !== code ? { value: null, reason: `This period was reported in ${p.currency}, so it cannot share a scale with the others.` } : { value: p.value, reason: null };
  };
  // Only what is drawn: a figure further back, or one we could not use, dates nothing.
  const each = chosen.flatMap((s) => {
    const last = kept.findLast((slot) => point(s, slot).value !== null), p = typeof last === 'string' ? at(s, last) : undefined;
    return p ? [{ name: s.definition.label.replace(' (EBIT)', ''), end: p.periodEnd, source: p.provenance?.source ?? null, url: p.provenance?.sourceUrl ?? null }] : [];
  });
  return {
    ...(code === 'INR' || code === 'USD' ? { currency: code } : {}),
    periods: kept.map((s) => name(typeof s === 'string' ? s : s.near)),
    ends: kept.map((s) => (typeof s === 'string' ? s : null)),
    series: chosen.map((s, i) => ({
      id: s.definition.key, name: s.definition.label, color: input.colors?.[s.definition.key] ?? (((i % 7) + 1) as ChartColor),
      values: kept.map((slot) => point(s, slot).value),
      reasons: kept.map((slot) => point(s, slot).reason),
    })),
    source: { name: newest?.provenance?.source ?? null, url: newest?.provenance?.sourceUrl, asOf: newest?.periodEnd ?? null, ...(each.length > 1 ? { each } : {}) },
  };
}
