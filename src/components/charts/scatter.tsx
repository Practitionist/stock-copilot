import type { CSSProperties } from 'react';
import { formatByUnit } from '@/lib/format';
import { NARROW, WIDE } from './axes';
import { Explore } from './explore';
import { placeLabels, scatterAxis } from './geometry/marks';
import { axisUnit, isNum, textWidth } from './geometry/scale';
import type { Measure } from './tables';
import { colorVar, type ChartColor } from './types';

export interface ScatterPoint { id: string; label: string; x: number | null; y: number | null; /** Index into `groups`. */ group?: number }
export interface ScatterProps {
  label: string;
  points: readonly ScatterPoint[];
  x: Measure & { scale?: 'linear' | 'log' };
  y: Measure;
  /** At most three: any two dots can touch, and more colours could not be told apart by everyone. */
  groups?: readonly { name: string; color?: ChartColor }[];
  selected?: readonly string[];
  /** Only from a client component. */
  onToggle?: (id: string) => void;
  height?: number;
}
/** Beside a dot. The readout and the list have the whole name. */
const short = (name: string) => (name.length > 24 ? `${name.slice(0, 23).trimEnd()}…` : name);
const placeable = (p: ScatterPoint, log: boolean): p is ScatterPoint & { x: number; y: number } => isNum(p.x) && isNum(p.y) && (!log || p.x > 0);

export function Scatter({ label, points, x, y, groups, selected = [], onToggle, height = 340 }: ScatterProps) {
  const log = x.scale === 'log';
  const shown = points.filter((p) => placeable(p, log)) as (ScatterPoint & { x: number; y: number })[];
  const left = points.length - shown.length;
  if (shown.length === 0) return <p className="text-ink-soft">None of these companies has both figures, so there is nothing to place on this chart.</p>;
  const xa = scatterAxis(shown.map((p) => p.x), [0, 100], x.scale);
  const ya = scatterAxis(shown.map((p) => p.y), [height, 0]);
  const xu = axisUnit(shown.map((p) => p.x), x.unit, x.currency);
  const yu = axisUnit(shown.map((p) => p.y), y.unit, y.currency);
  const gutter = Math.max(...ya.ticks.map((t) => textWidth(yu.tick(t)))) + 10;
  const color = (p: ScatterPoint) => colorVar(groups?.[p.group ?? 0]?.color ?? (((p.group ?? 0) % 3) + 1) as ChartColor);
  const at = shown.map((p) => ({ px: xa.at(p.x), py: ya.at(p.y) }));
  // Name the chosen companies, or everyone on a small chart. Phones have room for fewer names.
  const names = shown.flatMap((p, i) => ((selected.length ? selected.includes(p.id) : shown.length <= 14) ? [{ i, width: textWidth(short(p.label)) }] : []));
  const dots = at.map((q) => ({ x: q.px, y: q.py }));
  const layouts = [['viz-narrow', placeLabels(dots, names, NARROW, !selected.length)], ['viz-wide', placeLabels(dots, names, WIDE - gutter, !selected.length)]] as const;
  const size = shown.length > 60 ? 4.5 : 7;
  return (
    <div>
      <Explore label={label} height={height} above={28} below={48} idle={null} highlight="box" onPick={onToggle ? (i) => onToggle(shown[i]!.id) : undefined}
        hint={onToggle ? 'Pick a dot to select a company' : 'Point at a dot to read it'}
        keys={[{ name: y.name }, { name: x.name }]}
        boxes={at.map((q) => ({ x: q.px, y: q.py, w: 0, h: 0 }))}
        rows={shown.map((p) => ({ label: p.label, color: color(p), cells: [{ text: formatByUnit(p.y, y.unit, y.currency) }, { text: formatByUnit(p.x, x.unit, x.currency) }] }))}
        style={{ '--viz-left': `${gutter}px`, '--viz-right': '12px', '--viz-right-sm': '8px' } as CSSProperties}>
        <svg width="100%" height={height} className="absolute inset-0 overflow-visible">
          {ya.ticks.map((t) => <g key={t}><line x1="0" x2="100%" y1={ya.at(t)} y2={ya.at(t)} stroke={t === 0 ? 'var(--viz-axis)' : 'var(--viz-grid)'} shapeRendering="crispEdges" /><text x="-8" y={ya.at(t)} dy="0.33em" textAnchor="end">{yu.tick(t)}</text></g>)}
          {xa.ticks.map((t) => <g key={t}><line x1={`${xa.at(t)}%`} x2={`${xa.at(t)}%`} y1="0" y2={height} stroke={t === 0 && !log ? 'var(--viz-axis)' : 'var(--viz-grid)'} shapeRendering="crispEdges" /><text x={`${xa.at(t)}%`} y={height + 18} textAnchor="middle">{xu.tick(t)}</text></g>)}
          <text x="100%" y={height + 40} textAnchor="end" className="viz-strong">{x.name}{xu.caption ? `, ${xu.caption}` : ''}{log ? ' (each step is 10 times)' : ''} →</text>
        </svg>
        <svg width="100%" height={height} className="viz-fade absolute inset-0 overflow-visible" style={{ '--viz-delay': '0ms' } as CSSProperties}>
          {shown.map((p, i) => {
            const on = selected.includes(p.id);
            return (
              <g key={p.id}>
                {on ? <circle cx={`${at[i]!.px}%`} cy={at[i]!.py} r="11" fill="none" stroke="var(--ink)" strokeWidth="2" /> : null}
                <circle cx={`${at[i]!.px}%`} cy={at[i]!.py} r={size} fill={color(p)} stroke="var(--viz-paper)" strokeWidth="2" opacity={selected.length && !on ? 0.45 : 1} />
              </g>
            );
          })}
          {layouts.map(([room, placed]) => <g key={room} className={room}>{placed.map(({ i, end }) => <text key={i} x={`${at[i]!.px}%`} dx={end ? -15 : 15} y={at[i]!.py} dy="0.33em" textAnchor={end ? 'end' : 'start'} className={selected.length ? 'viz-strong' : undefined} style={{ paintOrder: 'stroke', stroke: 'var(--viz-paper)', strokeWidth: 4 }}>{short(shown[i]!.label)}</text>)}</g>)}
        </svg>
        <span className="viz-label viz-strong absolute -top-6 whitespace-nowrap" style={{ left: -gutter }}>↑ {y.name}{yu.caption ? `, ${yu.caption}` : ''}</span>
      </Explore>
      {groups && groups.length > 1 ? <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">{groups.map((g, i) => <li key={g.name} className="flex items-center gap-1.5"><span aria-hidden className="size-3 rounded-full" style={{ background: colorVar(g.color ?? ((i + 1) as ChartColor)) }} />{g.name}</li>)}</ul> : null}
      {left > 0 ? <p className="mt-2 text-[13px] text-ink-faint">{left} {left === 1 ? 'company is' : 'companies are'} left out because a figure is not available{log ? ' or is not above zero' : ''}.</p> : null}
    </div>
  );
}
