import type { CompanyView, MetricSeries } from '../../contracts/company.ts';
import type { MetricGroup } from '../../contracts/metrics.ts';
import { shownUnit } from '../../lib/format.ts';

export const GROUPS: readonly { group: MetricGroup; title: string; intro: string }[] = [
  { group: 'growth', title: 'Growth', intro: 'Is the business getting bigger, and is profit keeping up with sales?' },
  { group: 'profitability', title: 'Profitability', intro: 'How much of each sale is kept, and what the money in the business earns.' },
  { group: 'lender', title: 'Lending', intro: 'What the lender earns on its loans, how many go bad, and how big its safety cushion is.' },
  { group: 'cash', title: 'Cash', intro: 'Whether reported profit turns up as money in the bank.' },
  { group: 'balance', title: 'Debt and bills', intro: 'What the company owes and how easily it can pay.' },
  { group: 'forensic', title: 'Accounting checks', intro: 'Published formulas that look for unusual patterns. They raise questions; they do not prove anything.' },
  { group: 'ownership', title: 'Ownership', intro: 'How much the founders or controlling group own, and whether they have borrowed against it.' },
];
const hasValue = (s: MetricSeries, periodType: 'ANNUAL' | 'QUARTER') => s.history.some((p) => p.periodType === periodType && p.value !== null);

export interface MetricGroupView { group: MetricGroup; title: string; intro: string; series: MetricSeries[]; /** Measures with no value in any period, with one shared reason each. */ missing: { label: string; reason: string }[] }
/** Groups with at least one figure. A measure with nothing to show becomes a line of text instead of a row of "Not available". */
export function groupsFor(metrics: readonly MetricSeries[], periodType: 'ANNUAL' | 'QUARTER'): MetricGroupView[] {
  return GROUPS.flatMap((g) => {
    const mine = metrics.filter((m) => m.definition.group === g.group);
    const series = mine.filter((m) => hasValue(m, periodType));
    if (series.length === 0) return [];
    const missing = mine.filter((m) => !hasValue(m, periodType)).map((m) => ({ label: m.definition.label, reason: m.history.find((p) => p.periodType === periodType)?.reason ?? 'No source we can use reports it.' }));
    return [{ ...g, series, missing }];
  });
}

/** `currency` is set for amounts, and is the same in both years. */
export interface Change { series: MetricSeries; before: number; after: number; currency: string | null; beforeEnd: string; afterEnd: string }
const COMPARED = ['revenue', 'net_income', 'gross_margin', 'operating_margin', 'net_margin', 'roce', 'roe', 'ocf', 'fcf', 'receivable_days', 'inventory_days', 'debt_to_equity', 'interest_cover', 'nim', 'gross_npa', 'net_npa', 'provision_coverage', 'capital_adequacy', 'casa', 'netInterestIncome', 'deposits', 'loans'];
/** Figures from the last two yearly reports, for measures reported in both. */
export function yearlyChanges(metrics: readonly MetricSeries[]): Change[] {
  const ends = [...new Set(metrics.flatMap((m) => m.history.filter((p) => p.periodType === 'ANNUAL' && p.value !== null).map((p) => p.periodEnd)))].sort().reverse();
  const [afterEnd, beforeEnd] = ends;
  if (!afterEnd || !beforeEnd) return [];
  return COMPARED.flatMap((key) => {
    const series = metrics.find((m) => m.definition.key === key);
    const at = (end: string) => series?.history.find((p) => p.periodType === 'ANNUAL' && p.periodEnd === end && p.value !== null);
    const before = at(beforeEnd), after = at(afterEnd);
    // A company that changed the currency it reports in did not grow or shrink by the exchange rate.
    return series && before && after && before.currency === after.currency ? [{ series, before: before.value!, after: after.value!, currency: after.currency, beforeEnd, afterEnd }] : [];
  });
}

/** Which way it moved, never whether that is good. A move too small to matter is not called either. For a share shown to the second decimal, such as bad loans, a twentieth of a point counts. */
export function direction(c: Change): 'rose' | 'fell' | 'flat' {
  const size = Math.abs(c.after - c.before), { key, unit } = c.series.definition;
  // Rounded, because 4.35 less 4.3 is a hair under 0.05 to a computer.
  const small = unit === 'percent' ? Number(size.toFixed(4)) < (shownUnit(key, unit) === 'finePercent' ? 0.05 : 0.5) : c.before !== 0 && size / Math.abs(c.before) < 0.01;
  return small ? 'flat' : c.after > c.before ? 'rose' : 'fell';
}

/** How a figure moved, in its own unit: points for percentages, percent for money. Words, so it never depends on colour. */
export function describeChange({ series, before, after }: Pick<Change, 'series' | 'before' | 'after'>): string {
  const diff = after - before;
  const { key, unit } = series.definition;
  const way = diff > 0 ? 'up' : 'down';
  const size = Math.abs(diff);
  if (shownUnit(key, unit) === 'finePercent') return size < 0.005 ? 'no change' : `${way} ${size.toFixed(2)} points`;
  if (unit === 'percent') return size < 0.05 ? 'no change' : `${way} ${size.toFixed(1)} points`;
  if (unit === 'days') return Math.round(size) === 0 ? 'no change' : `${way} ${Math.round(size)} ${Math.round(size) === 1 ? 'day' : 'days'}`;
  if (unit === 'currency') {
    // A percentage of a loss, or from a loss to a profit, means nothing.
    if (before <= 0 || after < 0) return before < 0 && after > 0 ? 'from a loss to a profit' : before > 0 ? 'from a profit to a loss' : way;
    const pct = (100 * size) / before;
    return pct < 0.05 ? 'no change' : `${way} ${pct.toFixed(1)}%`;
  }
  return size < 0.005 ? 'no change' : `${way} ${size.toFixed(2)}`;
}

/** Two annual reports that can be compared word for word: the newest two we have read. */
export function comparableReports(filings: CompanyView['filings']): { older: CompanyView['filings'][number]; newer: CompanyView['filings'][number] } | null {
  const readable = filings.filter((f) => f.type === 'ANNUAL_REPORT' && f.status === 'INDEXED' && !f.isUpload && f.periodEnd !== null).sort((a, b) => b.periodEnd!.localeCompare(a.periodEnd!));
  const [newer] = readable;
  const older = readable.find((f) => f.periodEnd! < newer.periodEnd!);
  return newer && older ? { older, newer } : null;
}
