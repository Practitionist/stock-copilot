import { amount } from '@/components/charts/amount';
import { DataTable } from '@/components/charts/chart-frame';
import { Sparkline } from '@/components/charts/sparkline';
import { NotAvailable } from '@/components/data/not-available';
import { seriesColor } from '@/components/charts/types';
import type { Trend } from './figures';
import { trendTable } from './figures';

/** Revenue and net profit by year, each as a small line with its latest figure. */
export function TrendPair({ name, trend }: { name: string; trend: Trend }) {
  const span = `${trend.periods[0]?.short} to ${trend.periods.at(-1)?.short}`;
  return (
    <span className="flex flex-wrap gap-x-6 gap-y-1">
      {trend.series.map((s, i) => {
        const latest = s.values.at(-1);
        return (
          <span key={s.id} className="block w-[12.5rem]">
            <span className="block text-[13px] text-ink-faint">{s.name}, {span}</span>
            <span className="flex items-center gap-2">
              <Sparkline values={s.values} label={`${name}, ${s.name.toLowerCase()} by year`} unit="currency" currency={trend.currency} color={s.color ?? (i === 0 ? 1 : 2)} className="w-20 shrink-0" />
              <span className="tabular text-sm whitespace-nowrap" style={{ borderBottom: `2px solid ${seriesColor(s, i)}` }}>{latest == null ? <NotAvailable reason={s.reasons?.at(-1)} /> : amount(latest, 'currency', trend.currency)}</span>
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** The figures behind the small lines, for reading them as numbers. */
export function TrendTable({ caption, companies }: { caption: string; companies: readonly { name: string; trend: Trend | null }[] }) {
  const table = trendTable(caption, companies);
  if (table.rows.length === 0) return null;
  return (
    <details className="group">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm text-pen underline underline-offset-4 sm:min-h-9">Show these yearly figures as a table</summary>
      <p className="mb-2 text-[13px] text-ink-faint">Each year is the one in which the company’s accounting year ended. Amounts are in the currency of its accounts.</p>
      <DataTable table={table} />
    </details>
  );
}
