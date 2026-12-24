import type { AxisUnit, YScale } from './geometry/scale';
import { bandCentre, isKept, keepEvery, textWidth } from './geometry/scale';
import type { Period } from './types';

/** The plot at its narrowest (a 360px phone), and all the room a chart has when the wide version starts (30rem). */
export const NARROW = 270;
export const WIDE = 480;
/** Space for the tick labels, from the longest one. */
export const leftGutter = (s: YScale, unit: AxisUnit): number => Math.max(...s.ticks.map((t) => textWidth(unit.tick(t)))) + 10;

export interface AxesProps { height: number; scale: YScale; unit: AxisUnit; periods?: readonly Period[]; /** Hairline every period, for line charts. */ rules?: boolean; /** Plot width when the wide version starts. */ wideAt?: number }
/** Ruled lines, tick labels and period labels. Always drawn under the marks. */
export function Axes({ height, scale, unit, periods, rules, wideAt = WIDE - 50 }: AxesProps) {
  const count = periods?.length ?? 0;
  const need = Math.max(0, ...(periods ?? []).map((p) => textWidth(p.short))) + 8;
  const wide = keepEvery(count, need, wideAt);
  const narrow = keepEvery(count, need, NARROW);
  return (
    <svg width="100%" height={height} className="absolute inset-0 overflow-visible">
      {scale.ticks.map((t) => {
        const y = scale.y(t);
        const zero = t === 0;
        return (
          <g key={t}>
            <line x1="0" x2="100%" y1={y} y2={y} stroke={zero ? 'var(--viz-axis)' : 'var(--viz-grid)'} strokeWidth="1" shapeRendering="crispEdges" />
            <text x="-8" y={y} dy="0.33em" textAnchor="end">{unit.tick(t)}</text>
          </g>
        );
      })}
      {periods?.map((p, i) => {
        const x = `${bandCentre(i, count)}%`;
        const shownWide = isKept(i, count, wide);
        const shownNarrow = isKept(i, count, narrow);
        return (
          <g key={p.label}>
            {rules ? <line x1={x} x2={x} y1={height} y2={height + 5} stroke="var(--viz-axis)" shapeRendering="crispEdges" /> : null}
            {shownWide || shownNarrow ? <text className={shownWide && shownNarrow ? undefined : shownWide ? 'viz-wide' : 'viz-narrow'} x={x} y={height + 20} textAnchor="middle">{p.short}</text> : null}
          </g>
        );
      })}
    </svg>
  );
}
/** A period with nothing in it is marked as a gap, so it cannot be mistaken for a zero. */
export function Gaps({ missing, count, height }: { missing: readonly number[]; count: number; height: number }) {
  // Neighbouring gaps are drawn as one, without seams.
  const spans = missing.reduce<{ from: number; size: number }[]>((all, i) => {
    const last = all.at(-1);
    if (last && last.from + last.size === i) last.size += 1; else all.push({ from: i, size: 1 });
    return all;
  }, []);
  return (
    <>{spans.map(({ from, size }) => (
      <span key={from} className="absolute flex items-center justify-center overflow-hidden text-[13px] text-ink-faint" style={{ left: `${(from / count) * 100}%`, width: `${(size / count) * 100}%`, height, background: 'repeating-linear-gradient(135deg, transparent 0 5px, var(--viz-grid) 5px 6px)' }}>
        <span className="viz-wide viz-halo leading-5 whitespace-nowrap">No figure</span>
      </span>
    ))}</>
  );
}
/** The unit, said once, above the top ruled line. */
export function UnitCaption({ text, left }: { text: string | null; left: number }) {
  return text ? <span className="viz-label absolute -top-6 whitespace-nowrap" style={{ left: -left }}>{text}</span> : null;
}
/** Stretches with the plot; strokes inside keep their width (use vectorEffect). */
export function Stretch({ height, children }: { height: number; children: React.ReactNode }) {
  return <svg width="100%" height={height} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="absolute inset-0 overflow-visible">{children}</svg>;
}
