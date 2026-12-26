import type { CSSProperties } from 'react';
import { Popover } from '@/components/ui/popover';
import { formatByUnit, NOT_AVAILABLE, type CurrencyCode, type UnitKind } from '@/lib/format';
import { heatLimit, heatStep, type HeatStep } from './geometry/marks';
import { isNum } from './geometry/scale';

/** The shades and the ink that reads on them, for tables that need their own layout. */
export const FILL: Record<HeatStep, string> = { [-3]: 'var(--viz-neg-3)', [-2]: 'var(--viz-neg-2)', [-1]: 'var(--viz-neg-1)', 0: 'var(--viz-mid)', 1: 'var(--viz-pos-1)', 2: 'var(--viz-pos-2)', 3: 'var(--viz-pos-3)' };
export const ink = (s: HeatStep) => (Math.abs(s) === 3 ? 'var(--viz-on)' : 'var(--ink)');

export interface HeatmapProps {
  caption: string;
  /** Heading of the first column: "Sector", "Measure". */
  first: string;
  columns: readonly string[];
  rows: readonly { label: string; values: readonly (number | null)[]; reasons?: readonly (string | null)[] }[];
  unit: UnitKind;
  currency?: CurrencyCode;
  /** Where colour is neutral. Zero for growth; a sector average for a comparison. */
  middle?: number;
  /** Words for the two ends of the colour key. */
  low?: string; high?: string;
}
/** A real table whose cells are shaded, so every figure is readable and there is nothing to hover for. */
export function Heatmap({ caption, first, columns, rows, unit, currency, middle = 0, low = 'Lower', high = 'Higher' }: HeatmapProps) {
  const limit = heatLimit(rows.flatMap((r) => r.values), middle);
  return (
    <div className="viz">
      <div role="region" aria-label={caption} tabIndex={0} className="max-w-full overflow-x-auto">
        <table className="w-full table-fixed border-separate border-spacing-[2px] text-[13px] sm:text-sm max-sm:min-w-(--need)" style={{ '--need': `${6 + columns.length * 2.7}rem` } as CSSProperties}>
          <caption className="sr-only">{caption}</caption>
          <thead><tr><th scope="col" className="w-24 pb-1 text-left font-normal text-ink-soft sm:w-44">{first}</th>{columns.map((c) => <th key={c} scope="col" className="tabular pb-1 text-center font-normal text-ink-soft">{c}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, k) => (
              <tr key={r.label}>
                <th scope="row" className="sticky-col sticky left-0 bg-paper pr-2 text-left leading-tight font-normal">{r.label}</th>
                {columns.map((c, i) => {
                  const v = r.values[i];
                  if (!isNum(v)) return <td key={c} className="h-11 rounded-[3px] border border-dashed border-rule-strong text-center text-[13px]">
                    <Popover title={NOT_AVAILABLE} triggerClassName="min-h-6 cursor-help text-ink-faint underline decoration-dotted underline-offset-4"
                      trigger={<><span className="viz-narrow">n/a</span><span className="viz-wide">{NOT_AVAILABLE}</span><span className="sr-only">, show why</span></>}>{r.reasons?.[i] ?? 'No source we can use reports this yet.'}</Popover>
                  </td>;
                  const step = heatStep(v, middle, limit);
                  return <td key={c} className="viz-fade tabular h-11 rounded-[3px] text-center font-semibold" style={{ background: FILL[step], color: ink(step), '--i': i + k, '--viz-delay': '0ms' } as CSSProperties}>{formatByUnit(v, unit, currency)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 flex items-center gap-2 text-[13px] text-ink-soft">
        {low}<span aria-hidden className="flex gap-[2px]">{([-3, -2, -1, 0, 1, 2, 3] as const).map((s) => <span key={s} className="h-2.5 w-6 first:rounded-l-[3px] last:rounded-r-[3px]" style={{ background: FILL[s] }} />)}</span>{high}
        <span className="text-ink-faint">Neutral at {formatByUnit(middle, unit, currency)}</span>
      </p>
    </div>
  );
}
