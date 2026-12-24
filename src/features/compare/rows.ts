import type { CompanyView, MetricPoint } from '../../contracts/company.ts';
import { METRICS, type MetricDefinition, type MetricGroup } from '../../contracts/metrics.ts';

export type Cell = { kind: 'point'; point: MetricPoint } | { kind: 'not_applicable' } | { kind: 'none' };
export interface CompareGroup { group: MetricGroup; rows: { metric: MetricDefinition; cells: Cell[] }[] }

/** One row per measure that applies to at least one of the companies. A lender's inapplicable cell is never a blank or a zero. */
export function buildGroups(companies: CompanyView[]): CompareGroup[] {
  const groups = new Map<MetricGroup, CompareGroup['rows']>();
  for (const metric of METRICS) {
    const applies = companies.map((c) => (metric.appliesTo as readonly string[]).includes(c.instrument.entityType));
    if (!applies.some(Boolean)) continue;
    const cells = companies.map((c, i): Cell => {
      if (!applies[i]) return { kind: 'not_applicable' };
      const point = c.metrics.find((s) => s.definition.key === metric.key)?.latest;
      return point ? { kind: 'point', point } : { kind: 'none' };
    });
    groups.set(metric.group, [...(groups.get(metric.group) ?? []), { metric, cells }]);
  }
  return [...groups].map(([group, rows]) => ({ group, rows }));
}

/** The newest annual period any figure for this company comes from. */
export function fiscalPeriod(company: CompanyView): string | null {
  const ends = company.metrics.flatMap((s) => (s.definition.group !== 'valuation' && s.latest?.value != null ? [s.latest.periodEnd] : []));
  return ends.sort().at(-1) ?? null;
}

/** What the company's own accounts are in. The share's currency only stands in when we hold no amounts. */
export function reportingCurrency(company: CompanyView): string {
  return company.metrics.find((s) => s.definition.unit === 'currency' && s.latest?.value != null && s.latest.currency)?.latest?.currency ?? company.instrument.currency;
}

export function differences(companies: CompanyView[]): string[] {
  const out: string[] = [];
  const periods = new Set(companies.map(fiscalPeriod).filter(Boolean));
  if (periods.size > 1) out.push('The latest accounts end on different dates, so the figures cover different years. Check the date under each name.');
  if (new Set(companies.map(reportingCurrency)).size > 1) out.push('Some companies report in rupees and others in dollars. Amounts are shown as reported and are not converted, so compare percentages and ratios instead.');
  const lenders = companies.filter((c) => c.instrument.entityType !== 'GENERAL').length;
  if (lenders > 0 && lenders < companies.length) out.push('This mixes lenders or insurers with other businesses. Many measures apply to one kind only.');
  return out;
}
