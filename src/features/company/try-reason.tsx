import { ChartFrame } from '@/components/charts/chart-frame';
import { LimitChart } from '@/components/charts/limit-chart';
import { seriesTable } from '@/components/charts/tables';
import type { MetricSeries } from '@/contracts';
import { hasValues, pick, valuesOf } from './figures';

/** Measures people often set a limit on, and which side is fine. */
const CHOICES = [['casa', 'above'], ['operating_margin', 'above'], ['roe', 'above'], ['net_margin', 'above']] as const;
/** A reason to own the company, tried against every year we hold. The first limit is the average, which favours no answer. */
export function TryReason({ name, metrics }: { name: string; metrics: readonly MetricSeries[] }) {
  const choice = CHOICES.find(([key]) => hasValues(pick(metrics, [key], 'ANNUAL'), key, 3));
  if (!choice) return null;
  const [key, holds] = choice;
  const c = pick(metrics, [key], 'ANNUAL');
  const known = valuesOf(c, key).filter((v) => v !== null);
  const series = { ...c.series[0]!, name: c.series[0]!.name.replace(' (EBIT)', '') };
  const pad = Math.max(1, (Math.max(...known) - Math.min(...known)) * 0.2);
  return (
    <ChartFrame title={`Say you own ${name} because its ${series.name === 'CASA ratio' ? 'low-cost deposit share (CASA)' : series.name === 'ROE' ? 'ROE' : series.name.toLowerCase()} is strong`} subtitle="How strong is strong enough? Move the limit and see which years would have broken your reason." source={c.source} table={seriesTable({ caption: `${name}, ${series.name}, yearly`, ...c, unit: 'percent' })}>
      <LimitChart label={`${name}, ${series.name} against your limit`} periods={c.periods} series={series} unit="percent" initial={{ value: Math.round(known.reduce((a, v) => a + v, 0) / known.length), holds, label: 'Your limit' }} min={Math.max(0, Math.floor(Math.min(...known) - pad))} max={Math.ceil(Math.max(...known) + pad)} height={280} />
    </ChartFrame>
  );
}
