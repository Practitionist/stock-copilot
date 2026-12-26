import type { CSSProperties } from 'react';
import type { MetricSeries } from '@/contracts';
import { AsOf } from '@/components/data/as-of';
import { NotAvailable } from '@/components/data/not-available';
import { formatPercent, shownUnit, type CurrencyCode, type UnitKind } from '@/lib/format';
import { cn } from '@/lib/utils';
import { amount } from './amount';
import { fromMetrics } from './from-metrics';
import { isNum } from './geometry/scale';
import { Sparkline } from './sparkline';
import { colorVar, type ChartColor } from './types';

export interface TileChange { value: number; /** Percent change, or percentage points for a figure that is already a percentage. */ in: 'percent' | 'points'; versus: string; /** Decimals of the points, as the figure itself has. */ digits?: number }
export interface MetricTileProps {
  label: string;
  value: number | null;
  unit: UnitKind;
  currency?: CurrencyCode;
  reason?: string | null;
  change?: TileChange | null;
  /** Oldest first. */
  history?: readonly (number | null)[];
  color?: ChartColor;
  asOf: string | null;
  source?: string | null;
  sourceUrl?: string | null;
  className?: string;
}
/** Direction only. Whether a move is good is for the reader to judge, so it carries no colour. */
function Change({ change }: { change: TileChange }) {
  const digits = change.digits ?? 1, flat = Math.abs(change.value) < 0.5 / 10 ** digits;
  const up = change.value > 0;
  const size = change.in === 'percent' ? formatPercent(Math.abs(change.value)) : `${Math.abs(change.value).toFixed(digits)} points`;
  return (
    <p className="text-sm text-ink-soft">
      <span className="font-semibold text-ink">{flat ? 'No change' : `${up ? '▲ Up' : '▼ Down'} ${size}`}</span> {change.versus}
    </p>
  );
}
/** One headline figure with its direction and its history. Its colour matches the same measure in the charts below. */
export function MetricTile({ label, value, unit, currency, reason, change, history, color = 1, asOf, source, sourceUrl, className }: MetricTileProps) {
  return (
    <section aria-label={label} className={cn('flex min-w-0 flex-col rounded-lg px-3 pt-3 pb-3 sm:px-4', className)} style={{ background: `color-mix(in oklab, ${colorVar(color)} 7%, var(--paper))`, '--viz-paper': `color-mix(in oklab, ${colorVar(color)} 7%, var(--paper))` } as CSSProperties}>
      <h3 className="font-sans text-base font-semibold">{label}</h3>
      {isNum(value) ? <p className="mt-1 text-[1.5rem] leading-tight sm:text-[1.875rem] font-semibold tracking-tight">{amount(value, unit, currency)}</p> : <p className="my-2"><NotAvailable reason={reason} className="text-base" /></p>}
      {change && isNum(value) ? <Change change={change} /> : null}
      {history ? <Sparkline values={history} label={`${label} trend`} unit={unit} currency={currency} color={color} height={52} className="mt-2 w-full" /> : null}
      <AsOf date={asOf} label="To" source={source} sourceUrl={sourceUrl} className="mt-1" />
    </section>
  );
}

/** Tile props for one of our metrics: latest value, change on the year before, and history. */
export function metricTile(series: MetricSeries, color?: ChartColor): MetricTileProps {
  const { definition } = series;
  const annual = fromMetrics({ series: [series], periodType: 'ANNUAL' });
  const values = annual.series[0]?.values ?? [];
  const latest = series.latest?.periodType === 'ANNUAL' ? series.latest : [...series.history].filter((p) => p.periodType === 'ANNUAL').sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0] ?? null;
  const [before, now] = [values.at(-2), values.at(-1)];
  const points = definition.unit === 'percent', unit = shownUnit(definition.key, definition.unit);
  // A percentage change from zero or from a loss has no meaning, so none is shown.
  const change = isNum(before) && isNum(now) && (points || before > 0)
    ? { value: points ? now - before : ((now - before) / before) * 100, in: points ? 'points' as const : 'percent' as const, versus: 'on the year before', ...(unit === 'finePercent' ? { digits: 2 } : {}) }
    : null;
  return {
    label: definition.label, value: latest?.value ?? null, unit, currency: annual.currency, reason: latest?.reason, change,
    history: values, color, asOf: latest?.periodEnd ?? null, source: latest?.provenance?.source, sourceUrl: latest?.provenance?.sourceUrl,
  };
}
