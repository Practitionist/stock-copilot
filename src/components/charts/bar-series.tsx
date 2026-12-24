import type { CSSProperties } from 'react';
import type { CurrencyCode, UnitKind } from '@/lib/format';
import { amount } from './amount';
import { Axes, Gaps, leftGutter, NARROW, UnitCaption, WIDE } from './axes';
import { Explore } from './explore';
import { bar, stack } from './geometry/bars';
import { axisUnit, isNum, textWidth, yScale, type AxisUnit, type YScale } from './geometry/scale';
import { seriesColor, type Period, type Series } from './types';

const MAX_BAR = 34;
const emptyPeriods = (periods: readonly Period[], series: readonly Series[]) => periods.flatMap((_, i) => (series.every((s) => !isNum(s.values[i])) ? [i] : []));

/** Numbers over bars are all or nothing at each width, decided by the longest one, so none looks singled out. */
function labelClass(texts: readonly string[], slotShare: number): string | null {
  const need = Math.max(0, ...texts.map(textWidth)) + 1;
  if (need <= NARROW * slotShare) return '';
  return need <= (WIDE - 50) * slotShare ? 'viz-wide' : need <= 830 * slotShare ? 'viz-xl' : null;
}

export function GroupedBars({ series, scale, unit, count, labels = true }: { series: readonly Series[]; scale: YScale; unit: AxisUnit; count: number; labels?: boolean }) {
  const shown = labels ? labelClass(series.flatMap((s) => s.values.filter(isNum).map(unit.label)), 1 / count / series.length) : null;
  return (
    <>{Array.from({ length: count }, (_, i) => (
      <div key={i} className="absolute inset-y-0 flex justify-center gap-[2px]" style={{ left: `${((i + 0.07) / count) * 100}%`, width: `${86 / count}%` }}>
        {series.map((s, k) => {
          const b = bar(s.values[i], scale);
          const color = seriesColor(s, k);
          if (!b && series.every((o) => !isNum(o.values[i]))) return null;
          if (!b) return <span key={s.id} className="relative grow" style={{ maxWidth: MAX_BAR }}><span className="absolute inset-x-0 border-t-2 border-dotted border-ink-faint" style={{ top: scale.y(0) - 3 }} /></span>;
          const text = unit.label(s.values[i]!);
          return (
            <span key={s.id} className="relative grow" style={{ maxWidth: MAX_BAR }}>
              <span className="viz-grow absolute inset-x-0" style={{ top: b.top, height: Math.max(b.height, 1), background: color, borderRadius: b.negative ? '0 0 3px 3px' : '3px 3px 0 0', '--i': i, '--viz-origin': b.negative ? '0%' : '100%' } as CSSProperties} />
              {shown != null ? <span className={`viz-label viz-halo viz-fade viz-strong absolute left-1/2 -translate-x-1/2 whitespace-nowrap ${shown}`} style={{ top: b.negative ? b.top + b.height + 4 : b.top - 19, '--i': i } as CSSProperties}>{text}</span> : null}
            </span>
          );
        })}
      </div>
    ))}</>
  );
}
function StackedBars({ series, scale, unit, count }: { series: readonly Series[]; scale: YScale; unit: AxisUnit; count: number }) {
  const all = Array.from({ length: count }, (_, i) => stack(series.map((s) => s.values[i])));
  const fits = labelClass(all.map((s) => unit.label(s.high + s.low)), 1 / count);
  return (
    <>{all.map((st, i) => {
      const lastUp = st.segments.findLastIndex((g) => g != null && g.to > 0);
      const lastDown = st.segments.findLastIndex((g) => g != null && g.to < 0);
      const total = st.high + st.low;
      const text = unit.label(total);
      const shown = st.missing || st.segments.every((g) => !g) ? null : fits;
      return (
        <div key={i} className="absolute inset-y-0 flex justify-center" style={{ left: `${((i + 0.12) / count) * 100}%`, width: `${76 / count}%` }}>
          <span className="relative grow" style={{ maxWidth: MAX_BAR * 1.4 }}>
            <span className="viz-grow absolute inset-0" style={{ '--i': i, '--viz-origin': `${(scale.y(0) / Math.max(1, scale.y(scale.domain[0]))) * 100}%` } as CSSProperties}>
              {st.segments.map((g, k) => {
                if (!g) return null;
                const top = Math.min(scale.y(g.from), scale.y(g.to));
                const h = Math.abs(scale.y(g.from) - scale.y(g.to));
                const end = k === lastUp ? '3px 3px 0 0' : k === lastDown ? '0 0 3px 3px' : undefined;
                // The 2px of paper between parts is taken from the inner edge, so the outer edge stays exact.
                const inner = g.from === 0 ? 0 : Math.min(2, h / 2);
                return <span key={series[k]!.id} className="absolute inset-x-0" style={{ top: g.to < 0 ? top + inner : top, height: Math.max(h - inner, 1), background: seriesColor(series[k]!, k), borderRadius: end }} />;
              })}
            </span>
            {st.low < 0 && !st.missing ? <span className="viz-fade absolute -inset-x-1.5 h-1 rounded-full bg-ink outline-2 outline-(--viz-paper)" style={{ top: scale.y(total) - 2 }} /> : null}
            {shown != null ? <span className={`viz-label viz-halo viz-fade viz-strong absolute left-1/2 -translate-x-1/2 whitespace-nowrap ${shown}`} style={{ top: scale.y(st.high) - 19, '--i': i } as CSSProperties}>{text}</span> : null}
          </span>
        </div>
      );
    })}</>
  );
}

export interface BarSeriesProps {
  /** Name for screen readers, for example "Apple revenue and net profit by year". */
  label: string;
  periods: readonly Period[];
  series: readonly Series[];
  unit: UnitKind;
  currency?: CurrencyCode;
  /** Stacked parts must add up to something real; a total is printed only when every part is known. */
  mode?: 'grouped' | 'stacked';
  height?: number;
  /** Values the axis must reach, so that several charts can share one scale. */
  include?: readonly number[];
}
export function BarSeries({ label, periods, series, unit, currency = 'INR', mode = 'grouped', height = 280, include }: BarSeriesProps) {
  const count = periods.length;
  const stacks = mode === 'stacked' ? periods.map((_, i) => stack(series.map((s) => s.values[i]))) : null;
  const values = stacks ? stacks.flatMap((s) => [s.high, s.low]) : series.flatMap((s) => s.values);
  const scale = yScale(values, height, { zero: true, include });
  const axis = axisUnit([...values, ...(include ?? [])], unit, currency);
  const net = stacks?.some((s) => s.low < 0);
  return (
    <Explore label={label} height={height} above={26}
      keys={[...series.map((s, i) => ({ name: s.name, color: seriesColor(s, i), shape: 'bar' as const })), ...(stacks ? [{ name: 'Total', ...(net ? { color: 'var(--ink)', shape: 'line' as const } : {}) }] : [])]}
      rows={periods.map((p, i) => ({ label: p.label, cells: [...series.map((s) => ({ text: amount(s.values[i], unit, currency), reason: isNum(s.values[i]) ? null : s.reasons?.[i] })), ...(stacks ? [{ text: amount(stacks[i]!.missing ? null : stacks[i]!.high + stacks[i]!.low, unit, currency) }] : [])] }))}
      style={{ '--viz-left': `${leftGutter(scale, axis)}px` } as CSSProperties}>
      <Gaps missing={emptyPeriods(periods, series)} count={count} height={height} />
      <Axes height={height} scale={scale} unit={axis} periods={periods} />
      {mode === 'stacked' ? <StackedBars series={series} scale={scale} unit={axis} count={count} /> : <GroupedBars series={series} scale={scale} unit={axis} count={count} />}
      <UnitCaption text={axis.caption} left={leftGutter(scale, axis)} />
    </Explore>
  );
}
