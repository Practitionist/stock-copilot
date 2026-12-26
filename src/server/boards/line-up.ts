import { fromMetrics } from '../../components/charts/from-metrics.ts';
import type { BoardCompany, BoardPeriod, BoardSeries, BoardSpan } from '../../contracts/board.ts';
import type { MetricPoint, MetricSeries } from '../../contracts/company.ts';
import { COLORS } from '../../features/company/figures.ts';
import { list } from '../../lib/board/rules.ts';
import { currencyName, formatPeriod } from '../../lib/format.ts';

export interface Entry { company: BoardCompany; series: MetricSeries; /** Why every value is missing, when we know it for the whole series. */ reason: string | null }
export interface LinedUp { periods: BoardPeriod[]; series: BoardSeries[]; notes: string[] }

const DAY = 86_400_000;
/** Years of 52 or 53 weeks end a few days either side of a month end, so the days just before decide which month it is. */
const inside = (end: string) => new Date(Date.parse(end) - 10 * DAY);
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
const code = (c: string | null | undefined): 'INR' | 'USD' | null => (c === 'INR' || c === 'USD' ? c : null);

/**
 * Puts measures of one or more companies on one set of periods. Companies close their books in different months, so for
 * several of them a column holds the periods that ended in the same year or quarter, and says so. Real end dates are kept.
 */
export function lineUp(entries: readonly Entry[], span: BoardSpan, companyOrder: readonly string[]): LinedUp {
  const { periodType } = span;
  const own = (e: Entry) => e.series.history.filter((p) => p.periodType === periodType);
  const several = new Set(entries.map((e) => e.company.id)).size > 1;
  const months = new Set(entries.flatMap((e) => own(e).map((p) => inside(p.periodEnd).getUTCMonth())));
  const together = periodType === 'ANNUAL' ? months.size <= 1 : [...months].every((m) => m % 3 === 2);
  const column = (p: MetricPoint): string => {
    if (!several) return p.periodEnd.slice(0, 10);
    const d = inside(p.periodEnd);
    return lastDay(d.getUTCFullYear(), together ? d.getUTCMonth() : periodType === 'ANNUAL' ? 11 : d.getUTCMonth() - (d.getUTCMonth() % 3) + 2);
  };
  const real = new Map<string, MetricPoint>();
  // A changed year end can leave two reports in one column. The newer one is shown.
  const placed = entries.map((e, i) => {
    const history = own(e).flatMap((p): MetricPoint[] => {
      const at = column(p), key = `${i}|${at}`;
      if (real.has(key)) return [];
      real.set(key, p);
      // Every series carries its own currency here, so the check for one axis is the reducer's.
      return [{ ...p, periodEnd: at, currency: null }];
    });
    return { definition: { ...e.series.definition, key: String(i) }, latest: null, history };
  });
  const c = fromMetrics({ series: placed, periodType, limit: span.count });
  const labelled = c.periods.map((p, i): BoardPeriod => {
    if (together || !several) return p;
    const year = p.short.slice(-4);
    return periodType === 'ANNUAL' ? { label: `Years that ended in ${year}`, short: year } : { label: `Quarters that ended close to ${c.ends[i] ? formatPeriod(c.ends[i]!) : p.short}`, short: p.short };
  });
  const measures = new Set(entries.map((e) => e.series.definition.key)).size;
  const used = new Set<number>();
  const series = entries.map((e, i): BoardSeries => {
    const s = c.series[i], { definition } = e.series;
    const points = c.ends.map((end) => (end ? real.get(`${i}|${end}`) ?? null : null));
    const newest = points.findLast((p) => p?.value != null) ?? null;
    const preferred = several ? companyOrder.indexOf(e.company.id) + 1 : COLORS[definition.key];
    const color = [preferred, 1, 2, 3, 4, 5, 6, 7].find((n): n is number => typeof n === 'number' && n > 0 && !used.has(n)) ?? 1;
    used.add(color);
    return {
      id: `${e.company.id}|${definition.key}`, name: !several ? definition.label : measures === 1 ? e.company.short : `${e.company.short}, ${definition.label}`,
      companyId: e.company.id, metricKey: definition.key, unit: definition.unit, currency: definition.unit === 'currency' ? code(newest?.currency ?? e.company.accountsCurrency) : null, color: color as BoardSeries['color'],
      values: [...s.values], reasons: s.values.map((v, k) => (v !== null ? null : e.reason ?? s.reasons?.[k] ?? 'We hold no report for this period.')),
      ends: points.map((p) => p?.periodEnd.slice(0, 10) ?? null), source: newest?.provenance ?? null, sources: points.map((p) => (p?.value == null ? null : p.provenance ?? null)),
    };
  });
  return { periods: labelled, series, notes: several && !together && c.periods.length ? [`These companies close their ${periodType === 'ANNUAL' ? 'years' : 'quarters'} in different months. Each column holds the ${periodType === 'ANNUAL' ? 'years that ended in it' : 'quarters that ended closest to it'}.`] : [] };
}

/** Said once under a block whose amounts are in more than one currency. */
export function currencyNote(companies: readonly BoardCompany[]): string | null {
  const known = companies.filter((c) => c.accountsCurrency);
  const groups = Map.groupBy(known, (c) => c.accountsCurrency!);
  if (groups.size < 2) return null;
  return `Amounts are shown as reported and are not converted: ${[...groups].map(([cur, cs]) => `${list(cs.map((c) => c.short))} in ${currencyName(cur)}`).join(', ')}.`;
}
