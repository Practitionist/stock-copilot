import { amount } from '@/components/charts/amount';
import { ChartFrame } from '@/components/charts/chart-frame';
import { LineArea } from '@/components/charts/line-area';
import { seriesTable } from '@/components/charts/tables';
import type { MetricSeries } from '@/contracts';
import { reasonFigures, type CheckedReason } from './figures';

/**
 * One reason over time against the person's own limit, to sit beside the words about it: the title is read out but
 * not shown again. Draws nothing when there is nothing honest to draw.
 */
export function ReasonChart({ company, claim, metrics }: { company: string; claim: CheckedReason; metrics: readonly MetricSeries[] | undefined }) {
  const f = reasonFigures(claim, metrics ?? []);
  if (!f) return null;
  const title = `${company}: ${f.label.replace(' (EBIT)', '')} against your limit of ${amount(claim.threshold, f.unit, f.currency)}`;
  return (
    <ChartFrame title={title} hideTitle headingLevel={3} source={f.source}
      // A small chart among words is simply there: fading it in would only delay the reading.
      className="border-0 bg-transparent p-0 sm:p-0 [&_.viz-fade]:animate-none [&_.viz-wipe]:animate-none"
      table={seriesTable({ caption: `${company}, ${f.label} against your limit`, periods: f.periods, series: [f.series], unit: f.unit, currency: f.currency })}>
      <LineArea label={title} periods={f.periods} series={[f.series]} unit={f.unit} currency={f.currency} limit={f.limit} height={120} />
    </ChartFrame>
  );
}
