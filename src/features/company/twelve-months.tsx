import { amount } from '@/components/charts/amount';
import type { CompanyView, LineItem, StatementLines } from '@/contracts';
import { formatPercent, formatPeriod } from '@/lib/format';
import { currentPoint } from './figures';
import { lastTwelveMonths } from './statement-rows';

/** Shown when quarters have been reported since the last full year, so the page does not open on old news. */
export function LastTwelveMonths({ company, annual, quarterly }: { company: Pick<CompanyView, 'metrics' | 'instrument'>; annual: readonly StatementLines[]; quarterly: readonly StatementLines[] }) {
  const lender = company.instrument.entityType === 'BANK' || company.instrument.entityType === 'NBFC';
  const lines: readonly (readonly [LineItem, string])[] = lender ? [['revenue', 'Revenue'], ['netIncome', 'Net profit'], ['netInterestIncome', 'Net interest income']] : [['revenue', 'Revenue'], ['netIncome', 'Net profit'], ['operatingCashFlow', 'Cash from operations']];
  const t = lastTwelveMonths(quarterly, annual[0]?.periodEnd ?? null, lines.map(([k]) => k));
  if (!t) return null;
  const currency = t.currency === 'USD' ? 'USD' as const : 'INR' as const;
  const roe = currentPoint(company.metrics, 'roe');
  const cells = lines.flatMap(([key, label]) => {
    const now = t.sums[key], before = t.before?.[key];
    if (now == null) return [];
    const pct = before != null && before > 0 ? (100 * (now - before)) / before : null;
    return [{ label, value: amount(now, 'currency', currency), change: pct === null ? null : `${pct >= 0 ? '▲ Up' : '▼ Down'} ${formatPercent(Math.abs(pct))}` }];
  });
  if (cells.length === 0) return null;
  if (roe?.periodType === 'QUARTER' && roe.periodEnd.slice(0, 10) === t.periodEnd) cells.push({ label: 'ROE', value: formatPercent(roe.value), change: null });
  return (
    <section aria-labelledby="ttm-title" className="border-l-4 border-pen bg-pen-wash px-4 py-3 sm:px-5">
      <h3 id="ttm-title" className="text-xl">Last 12 months, to {formatPeriod(t.periodEnd)}</h3>
      <p className="text-sm text-ink-soft">The newest four quarters added up{t.before ? ', against the four before them' : ''}. The tiles below are for the last full year.</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
        {cells.map((c) => <div key={c.label}><dt className="text-sm font-semibold">{c.label}</dt><dd className="text-xl leading-tight font-semibold sm:text-2xl">{c.value}{c.change ? <span className="block text-sm font-normal text-ink-soft">{c.change}</span> : null}</dd></div>)}
      </dl>
    </section>
  );
}
