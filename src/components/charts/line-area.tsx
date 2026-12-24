import type { CSSProperties, ReactNode } from 'react';
import type { CurrencyCode, UnitKind } from '@/lib/format';
import { amount } from './amount';
import { Axes, Gaps, leftGutter, Stretch, UnitCaption, WIDE } from './axes';
import { Explore } from './explore';
import { areaPath, axisUnit, bandCentre, holds, isNum, linePaths, textWidth, yScale, type AxisUnit, type Limit, type YScale } from './geometry/scale';
import { seriesColor, type Period, type Series } from './types';

export type { Limit } from './geometry/scale';

export function Lines({ series, scale, count, height, area, limit, offset = 0 }: { series: readonly Series[]; scale: YScale; count: number; height: number; area?: boolean; limit?: Limit; offset?: number }) {
  const x = (i: number) => bandCentre(i, count);
  const base = scale.zero ?? height;
  return (
    <div className="viz-wipe absolute inset-0">
      <Stretch height={height}>
        {series.map((s, k) => {
          const { line } = linePaths(s.values, x, scale.y, s.breaks);
          return (
            <g key={s.id}>
              {area ? <path d={areaPath(s.values, x, scale.y, base, s.breaks)} fill={seriesColor(s, k + offset)} opacity="0.14" /> : null}
              <path d={line} fill="none" stroke={seriesColor(s, k + offset)} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" strokeDasharray={s.dashed ? '7 6' : undefined} />
            </g>
          );
        })}
      </Stretch>
      <svg width="100%" height={height} className="absolute inset-0 overflow-visible">
        {series.map((s, k) => {
          const { points, alone } = linePaths(s.values, x, scale.y, s.breaks);
          const last = points.findLastIndex((p) => p != null);
          return points.map((p, i) => {
            if (!p || (count > 14 && i !== last && !alone.includes(i))) return null;
            const broken = limit != null && !holds(s.values[i]!, limit);
            const common = { stroke: 'var(--viz-paper)', strokeWidth: 2 };
            // Broken points change shape as well as colour. The nested svg lets a pixel-sized square sit at a percentage.
            return broken
              ? <svg key={`${s.id}-${i}`} x={`${p.x}%`} y={p.y} overflow="visible"><rect x="-5.5" y="-5.5" width="11" height="11" transform="rotate(45)" fill="var(--down)" {...common} /></svg>
              : <circle key={`${s.id}-${i}`} cx={`${p.x}%`} cy={p.y} r={i === last ? 5.5 : 4.5} fill={seriesColor(s, k + offset)} {...common} />;
          });
        })}
      </svg>
    </div>
  );
}

/** Names at the line ends, where they are far enough apart to belong to their line. Otherwise the key above does the job. */
export function endLabels(series: readonly Series[], scale: YScale, unit: AxisUnit): { labels: { name: string; value: string; y: number; two: boolean }[]; right: number; rightSmall: number } {
  const all = series.flatMap((s) => {
    const v = s.values.at(-1);
    return isNum(v) ? [{ name: s.name, value: unit.label(v), y: scale.y(v) }] : [];
  }).sort((a, b) => a.y - b.y);
  const gap = Math.min(Infinity, ...all.slice(1).map((l, i) => l.y - all[i]!.y));
  if (all.length === 0 || gap < 16) return { labels: [], right: 0, rightSmall: 0 };
  const two = gap >= 34;
  const width = (l: { name: string; value: string }) => (two ? Math.max(textWidth(l.name), textWidth(l.value)) : textWidth(l.name) + textWidth(l.value) + 6);
  // One line needs only its value: the title and key already name it.
  if (series.length === 1) return { labels: [{ ...all[0]!, name: '', two: false }], right: textWidth(all[0]!.value) - 2, rightSmall: textWidth(all[0]!.value) - 2 };
  return { labels: all.map((l) => ({ ...l, two })), right: Math.max(...all.map(width)) + 6, rightSmall: Math.max(...all.map((l) => textWidth(l.value))) - 2 };
}
export function EndLabels({ labels, count, height }: { labels: ReturnType<typeof endLabels>['labels']; count: number; height: number }) {
  const x = `${bandCentre(count - 1, count)}%`;
  return (
    <svg width="100%" height={height} className="viz-fade absolute inset-0 overflow-visible" style={{ '--viz-delay': '700ms' } as CSSProperties}>
      {labels.map((l) => (
        <g key={l.name}>
          <text x={x} dx="13" y={l.y} dy={l.two ? '-0.1em' : '0.33em'} className="viz-strong" style={{ paintOrder: 'stroke', stroke: 'var(--viz-paper)', strokeWidth: 3 }}>{l.value}{l.two || !l.name ? null : <tspan className="viz-wide" dx="6" style={{ fontWeight: 400 }}>{l.name}</tspan>}</text>
          {l.two ? <text x={x} dx="13" y={l.y} dy="1.05em" className="viz-wide">{l.name}</text> : null}
        </g>
      ))}
    </svg>
  );
}

export interface LineAreaProps {
  label: string;
  periods: readonly Period[];
  /** One to four. More than four lines cannot be told apart: split them into several charts. */
  series: readonly Series[];
  unit: UnitKind;
  currency?: CurrencyCode;
  height?: number;
  /** A wash under the line, for one series. The axis then starts at zero, because the area is read as an amount. */
  area?: boolean;
  /** Draws the limit with the broken side shaded, and marks each period that breaks it. Use with one series. */
  limit?: Limit;
  /** Values the axis must reach, for example the ends of a draggable limit. */
  include?: readonly number[];
  /** Every line of the charts beside this one, when they are read together. All then rest on the last period they share. */
  among?: readonly Pick<Series, 'values'>[];
  overlay?: ReactNode;
}
export const lineScale = ({ series, area, limit, include, height = 260 }: Pick<LineAreaProps, 'series' | 'area' | 'limit' | 'include' | 'height'>): YScale =>
  yScale(series.flatMap((s) => s.values), height, { zero: area, include: [...(limit ? [limit.value] : []), ...(include ?? [])] });

export function LineArea(props: LineAreaProps) {
  const { label, periods, series, unit, currency = 'INR', height = 260, area, limit, overlay, among } = props;
  const count = periods.length;
  const scale = lineScale(props);
  const axis = axisUnit([...series.flatMap((s) => s.values), ...scale.domain], unit, currency);
  // The draggable handle takes the place of the end labels, so it never covers a figure.
  const ends = overlay ? { labels: [], right: 60, rightSmall: 56 } : endLabels(series, scale, axis);
  const limitY = limit ? scale.y(limit.value) : 0;
  const failBelow = limit?.holds === 'above';
  // The name sits on the broken side, unless the limit is at the edge of the plot and it would run into the axis.
  const nameBelow = failBelow ? limitY + 22 <= height : limitY < 20;
  const limitText = limit ? `${limit.label ?? 'Limit'}: ${amount(limit.value, unit, currency)}` : '';
  // Above the plot, where no line or label can run into it.
  const caption = [axis.caption, scale.zero == null ? `Scale starts at ${axis.tick(scale.domain[0])}` : null].filter(Boolean).join('. ') || null;
  const gutter = leftGutter(scale, axis);
  // The limit's name goes to the end where the line is further away from it.
  const away = (vs: readonly (number | null)[]) => Math.min(999, ...vs.filter(isNum).map((v) => Math.abs(scale.y(v) - limitY)));
  const nameRight = limit != null && away(series[0]?.values.slice(-3) ?? []) > away(series[0]?.values.slice(0, 3) ?? []);
  // Companies report in different months. Until everyone has, the readout rests on the last period they share.
  const together = among ?? series;
  const shared = together.length > 1 ? periods.findLastIndex((_, i) => together.every((s) => isNum(s.values[i]))) : -1;
  const rest = shared < 0 || shared === count - 1 ? {} : { idle: shared, idleWord: 'latest for all' };
  return (
    <Explore label={label} height={height} highlight="line" above={caption ? 28 : 8} {...rest}
      keys={[...series.map((s, i) => ({ name: s.name, color: seriesColor(s, i), shape: 'line' as const })), ...(limit ? [{ name: 'Against the limit' }] : [])]}
      rows={periods.map((p, i) => ({
        label: p.label,
        cells: [
          ...series.map((s) => ({ text: amount(s.values[i], unit, currency), reason: isNum(s.values[i]) ? null : s.reasons?.[i] })),
          ...(limit ? [{ text: isNum(series[0]?.values[i]) ? (holds(series[0]!.values[i]!, limit) ? 'Holds' : 'Broken') : 'Not checked' }] : []),
        ],
      }))}
      overlay={overlay}
      style={{ '--viz-left': `${gutter}px`, '--viz-right': `${ends.right}px`, '--viz-right-sm': `${ends.rightSmall}px` } as CSSProperties}>
      {limit ? (
        <>
          <span className="absolute inset-x-0" style={{ background: 'var(--down-wash)', top: failBelow ? limitY : 0, height: failBelow ? height - limitY : limitY }} />
          <span className="absolute inset-x-0" style={{ background: 'var(--up-wash)', opacity: 0.55, top: failBelow ? 0 : limitY, height: failBelow ? limitY : height - limitY }} />
        </>
      ) : null}
      <Gaps missing={periods.flatMap((_, i) => (series.every((s) => !isNum(s.values[i])) ? [i] : []))} count={count} height={height} />
      <Axes height={height} scale={scale} unit={axis} periods={periods} rules wideAt={WIDE - gutter - ends.right} />
      {limit ? (
        <svg width="100%" height={height} className="absolute inset-0 overflow-visible">
          <line x1="0" x2="100%" y1={limitY} y2={limitY} stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="6 4" />
          <text x={nameRight ? '100%' : '0'} dx={nameRight ? -6 : 6} textAnchor={nameRight ? 'end' : 'start'} y={nameBelow ? limitY + 17 : limitY - 8} className="viz-strong" style={{ paintOrder: 'stroke', stroke: nameBelow === failBelow ? 'var(--down-wash)' : 'var(--viz-paper)', strokeWidth: 4 }}>{limitText}</text>
        </svg>
      ) : null}
      <Lines series={series} scale={scale} count={count} height={height} area={area} limit={limit} />
      <EndLabels labels={ends.labels} count={count} height={height} />
      <UnitCaption text={caption} left={gutter} />
    </Explore>
  );
}
