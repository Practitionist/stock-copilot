import { NotAvailable } from '@/components/data/not-available';
import type { CurrencyCode, UnitKind } from '@/lib/format';
import { cn } from '@/lib/utils';
import { amount } from './amount';
import { isNum, real } from './geometry/scale';
import { colorVar, type ChartColor } from './types';

export interface CompareBarProps {
  value: number | null;
  /** Every value in the column, so that all rows share one scale. */
  all: readonly (number | null)[];
  unit: UnitKind;
  currency?: CurrencyCode;
  /** A middle value to compare with, drawn as a line. Say what it is in the column heading. */
  marker?: number | null | readonly number[];
  /** Where the scale stops when one value would flatten all the others. A longer bar runs to the end and is cut with a gap. */
  cap?: number;
  color?: ChartColor;
  reason?: string | null;
  className?: string;
}
/** A figure with its size beside it, for table rows. Values below zero run left from a shared zero line. */
export function CompareBar({ value, all, unit, currency, marker, cap, color = 1, reason, className }: CompareBarProps) {
  if (!isNum(value)) return <NotAvailable reason={reason} />;
  const marks = real(Array.isArray(marker) ? marker : [marker as number | null | undefined]);
  const known = real([...all, value, ...marks]).map((v) => (cap == null ? v : Math.min(v, cap)));
  const over = cap != null && value > cap;
  const low = Math.min(0, ...known);
  const span = Math.max(0, ...known) - low || 1;
  const at = (v: number) => ((Math.min(v, cap ?? v) - low) / span) * 100;
  // Every row keeps the same room for its figure. Otherwise the bars would have different lengths for the same value.
  const room = Math.max(...[...all, value].map((v) => (isNum(v) ? amount(v, unit, currency).length : 0)));
  return (
    <span className={cn('inline-grid w-full min-w-28 grid-cols-[minmax(3rem,1fr)_auto] items-center gap-2', className)}>
      <span aria-hidden className="relative block h-3">
        <span className="absolute inset-0 my-auto h-px bg-viz-grid" />
        <span className="viz-grow-x absolute inset-y-0 rounded-[2px]" style={{ left: `${Math.min(at(0), at(value))}%`, width: `max(1px, ${Math.abs(at(value) - at(0))}%)`, background: colorVar(color) }} />
        {low < 0 ? <span className="absolute -inset-y-0.5 w-px bg-ink-soft" style={{ left: `${at(0)}%` }} /> : null}
        {over ? <span className="absolute inset-y-0 right-1.5 w-1 -skew-x-12 bg-paper" /> : null}
        {marks.map((m, i) => <span key={i} className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-ink outline-1 outline-paper" style={{ left: `${at(m)}%` }} />)}
      </span>
      <span className="tabular text-right whitespace-nowrap" style={{ minWidth: `${room}ch` }}>{amount(value, unit, currency)}</span>
    </span>
  );
}
