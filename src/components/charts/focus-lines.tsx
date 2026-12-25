import type { CSSProperties } from 'react';
import type { CurrencyCode, UnitKind } from '@/lib/format';
import { amount } from './amount';
import { Axes, Gaps, leftGutter, UnitCaption, WIDE } from './axes';
import { Explore } from './explore';
import { bandCentre, isNum, textWidth, axisUnit, yScale } from './geometry/scale';
import { spread } from './geometry/spread';
import { Lines } from './line-area';
import { colorVar, type Period, type Series } from './types';

const LINE = 16;
/** "HDFC Bank", "Axis Bank": what every name ends in tells nobody apart, and there is little room at the end of a line. */
export function withoutCommonEnd(names: readonly string[]): string[] {
  const last = names[0]?.split(' ').at(-1);
  return names.length > 1 && last && names.every((n) => n.includes(' ') && n.endsWith(` ${last}`)) ? names.map((n) => n.slice(0, -last.length - 1)) : [...names];
}

/** Many companies over time: the one asked about in colour, the others in grey, each named at its end. The figures of any year are in the readout. */
export function FocusLines({ label, periods, series, focusId, unit, currency = 'INR', height = 280 }: { label: string; periods: readonly Period[]; series: readonly Series[]; focusId: string; unit: UnitKind; currency?: CurrencyCode; height?: number }) {
  // Drawn last, so it lies on top.
  const inOrder = [...series.filter((s) => s.id !== focusId), ...series.filter((s) => s.id === focusId)].map((s) => ({ ...s, color: s.id === focusId ? 1 as const : 'mute' as const }));
  const count = periods.length, scale = yScale(series.flatMap((s) => s.values), height), axis = axisUnit([...series.flatMap((s) => s.values), ...scale.domain], unit, currency), gutter = leftGutter(scale, axis);
  const short = withoutCommonEnd(inOrder.map((s) => s.name));
  const ends = inOrder.flatMap((s, i) => { const at = s.values.findLastIndex(isNum); return at < 0 ? [] : [{ id: s.id, name: short[i], at, y: scale.y(s.values[at]!) }]; }).sort((a, b) => a.y - b.y);
  const places = spread(ends.map((e) => e.y), LINE, -4, height + 4);
  const right = Math.max(...ends.map((e) => textWidth(e.name))) + 22;
  const shown = [...inOrder].reverse();
  const caption = [axis.caption, scale.zero == null ? `Scale starts at ${axis.tick(scale.domain[0])}` : null].filter(Boolean).join('. ') || null;
  return (
    <Explore label={label} height={height} highlight="line" above={caption ? 28 : 8}
      keys={shown.map((s) => ({ name: s.name, color: colorVar(s.color), shape: 'line' as const }))}
      rows={periods.map((p, i) => ({ label: p.label, cells: shown.map((s) => ({ text: amount(s.values[i], unit, currency), reason: isNum(s.values[i]) ? null : s.reasons?.[i] })) }))}
      style={{ '--viz-left': `${gutter}px`, '--viz-right': `${right}px`, '--viz-right-sm': `${right}px` } as CSSProperties}>
      <Gaps missing={periods.flatMap((_, i) => (series.every((s) => !isNum(s.values[i])) ? [i] : []))} count={count} height={height} />
      <Axes height={height} scale={scale} unit={axis} periods={periods} rules wideAt={WIDE - gutter - right} />
      <Lines series={inOrder} scale={scale} count={count} height={height} />
      <svg width="100%" height={height} className="viz-fade absolute inset-0 overflow-visible">
        {ends.map((e, i) => (
          <g key={e.id}>
            <svg x={`${bandCentre(count - 1, count)}%`} y="0" overflow="visible"><path d={`M${e.at === count - 1 ? 7 : 0} ${e.y}L18 ${places[i]}`} fill="none" stroke="var(--viz-grid)" /></svg>
            <text x={`${bandCentre(count - 1, count)}%`} dx="21" y={places[i]} dy="0.33em" className={e.id === focusId ? 'viz-strong' : undefined}>{e.name}</text>
          </g>
        ))}
      </svg>
      <UnitCaption text={caption} left={gutter} />
    </Explore>
  );
}
/** Whether every line still has a name that can be read. */
export const FOCUS_LINES = 12;
