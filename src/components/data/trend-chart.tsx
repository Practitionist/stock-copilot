import { ChartFrame } from '@/components/charts/chart-frame';
import { LineArea, type Limit } from '@/components/charts/line-area';
import { seriesTable } from '@/components/charts/tables';
import type { ChartColor, ChartSource } from '@/components/charts/types';
import type { CurrencyCode, UnitKind } from '@/lib/format';

export interface TrendPoint { label: string; value: number | null; reason?: string | null }
export interface TrendChartProps { title: string; points: readonly TrendPoint[]; unit: UnitKind; currency?: CurrencyCode; color?: ChartColor; limit?: Limit; source?: ChartSource; example?: boolean; headingLevel?: 2 | 3 | 4; className?: string }

/** One measure over time in a frame, for places that have plain points rather than metric series. Oldest first. */
export function TrendChart({ title, points, unit, currency = 'INR', color, limit, source, example, headingLevel, className }: TrendChartProps) {
  const periods = points.map((p) => ({ label: p.label, short: p.label }));
  const series = [{ id: 'value', name: title, color, values: points.map((p) => p.value), reasons: points.map((p) => p.reason ?? null) }];
  const known = points.filter((p) => p.value != null).length;
  return (
    <ChartFrame title={title} className={className} headingLevel={headingLevel} example={example} source={source ?? { name: null, asOf: null }}
      empty={known < 2 ? 'There is not enough history to draw a chart.' : null}
      table={seriesTable({ caption: title, periods, series, unit, currency })}>
      <LineArea label={title} periods={periods} series={series} unit={unit} currency={currency} limit={limit} height={200} />
    </ChartFrame>
  );
}
