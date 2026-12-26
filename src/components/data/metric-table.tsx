import type { MetricSeries } from '@/contracts';
import { Popover } from '@/components/ui/popover';
import { formatPeriod } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MetricValue } from './metric-value';

export interface MetricTableProps {
  series: readonly MetricSeries[];
  periodType: 'ANNUAL' | 'QUARTER';
  caption: string;
  hideCaption?: boolean;
  /** Most recent periods to show. */
  periods?: number;
  className?: string;
}
/** Newest period first, so the latest figures are visible on a phone without scrolling. */
export function MetricTable({ series, periodType, caption, hideCaption, periods = 6, className }: MetricTableProps) {
  const columns = [...new Set(series.flatMap((s) => s.history.filter((p) => p.periodType === periodType).map((p) => p.periodEnd)))]
    .sort().reverse().slice(0, periods);
  if (columns.length === 0) return <p className="text-ink-soft">{caption}: no {periodType === 'ANNUAL' ? 'annual' : 'quarterly'} figures are available yet.</p>;
  return (
    <div role="region" aria-label={caption} tabIndex={0} className={cn('max-w-full overflow-x-auto', className)}>
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption className={hideCaption ? 'sr-only' : 'pb-2 text-left font-semibold'}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky-col sticky left-0 z-10 border-b border-rule-strong bg-paper py-2 pr-3 text-left font-semibold text-ink-soft">Metric</th>
            {columns.map((c) => <th key={c} scope="col" className="tabular border-b border-rule-strong px-3 py-2 text-right font-semibold whitespace-nowrap text-ink-soft">{formatPeriod(c)}</th>)}
          </tr>
        </thead>
        <tbody>
          {series.map((s) => (
            <tr key={s.definition.key}>
              <th scope="row" className="sticky-col sticky left-0 z-10 w-40 max-w-44 min-w-32 border-b border-rule bg-paper py-2 pr-3 text-left font-normal">
                <Popover title={s.definition.label} side="right" align="start" triggerClassName="min-h-6 cursor-help text-left underline decoration-rule-strong decoration-dotted underline-offset-4" trigger={s.definition.label}>
                  {s.definition.plain}
                </Popover>
              </th>
              {columns.map((c) => (
                <td key={c} className="border-b border-rule px-3 py-2 text-right">
                  <MetricValue definition={s.definition} point={s.history.find((p) => p.periodType === periodType && p.periodEnd === c)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
