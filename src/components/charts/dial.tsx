import { NotAvailable } from '@/components/data/not-available';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { dialAngle, onDial, zoneArcs, zoneOf, type DialScale } from './geometry/dial';
import { colorVar } from './types';

export type { DialScale } from './geometry/dial';
/** Published cut-offs of three accounting checks. Each is its own scale; they are never added up or averaged. */
export const DIAL_SCALES = {
  beneish: { min: -4, max: 0, zones: [{ to: -1.78, label: 'Usual range', tone: 'up' }, { to: 0, label: 'Worth a closer look', tone: 'down' }] },
  altman: { min: 0, max: 5, zones: [{ to: 1.1, label: 'Stressed', tone: 'down' }, { to: 2.6, label: 'In between', tone: 'warn' }, { to: 5, label: 'Comfortable', tone: 'up' }] },
  piotroski: { min: 0, max: 9, zones: [{ to: 9, label: 'of 9 checks passed', tone: 'mute' }] },
} as const satisfies Record<string, DialScale>;

export interface DialProps {
  label: string;
  value: number | null;
  reason?: string | null;
  scale: DialScale;
  digits?: number;
  /** What the check is, in plain words. */
  plain?: string;
  className?: string;
}
const TONE = { up: 'text-up', warn: 'text-warn', down: 'text-down', mute: 'text-ink' } as const;
const R = 104;
/** One value on a published scale, with the cut-offs marked. Not for scores we made up, and never a rating of a share. */
export function Dial({ label, value, reason, scale, digits = 2, plain, className }: DialProps) {
  const known = value != null && Number.isFinite(value);
  const at = known ? dialAngle(value, scale) : null;
  const zone = known ? zoneOf(value, scale) : null;
  const counted = scale.zones.length === 1;
  const marks = [scale.min, ...scale.zones.map((z) => z.to)];
  const tip = at ? onDial(at.angle, R - 25) : null;
  const text = known ? `${label}: ${formatNumber(value, digits)}, ${zone!.label}` : `${label}: not available`;
  return (
    <div className={cn('viz min-w-0', className)}>
      <p className="text-center font-semibold">{label}</p>
      <div className="mx-auto max-w-[17.5rem]">
        <svg role="img" aria-label={text} viewBox="-140 -124 280 138" className="block w-full">
          {counted
            ? Array.from({ length: scale.max }, (_, i) => {
              const piece = zoneArcs({ min: scale.min, max: scale.max, zones: Array.from({ length: scale.max }, (_, k) => ({ to: k + 1, label: '', tone: 'mute' })) }, R - 18, R)[i]!;
              return <path key={i} d={piece.path} fill={known && i < value ? 'var(--viz-1)' : 'var(--viz-grid)'} />;
            })
            : zoneArcs(scale, R - 18, R).map((z) => <path key={z.zone.label} d={z.path} fill={colorVar(z.zone.tone)} opacity={zone === z.zone ? 1 : 0.28} />)}
          {marks.map((m) => {
            const p = onDial(dialAngle(m, scale).angle, R + 13);
            return <text key={m} x={p.x} y={p.y} dy="0.3em" textAnchor={Math.abs(p.x) < 20 ? 'middle' : p.x < 0 ? 'end' : 'start'}>{formatNumber(m, 2)}</text>;
          })}
          {tip && !counted ? (
            <g className="viz-fade">
              <line x1="0" y1="0" x2={tip.x} y2={tip.y} stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
              <circle r="6.5" fill="var(--ink)" stroke="var(--viz-paper)" strokeWidth="2.5" />
            </g>
          ) : null}
          {counted && known ? <text y="-14" textAnchor="middle" className="viz-strong" style={{ fontSize: 46 }}>{formatNumber(value, 0)}</text> : null}
        </svg>
      </div>
      <p className="mt-1 text-center">
        {known && zone ? (
          <>{counted ? null : <span className="mr-2 text-2xl font-semibold">{formatNumber(value, digits)}</span>}<span className={cn('font-semibold', TONE[zone.tone])}>{zone.label}</span></>
        ) : <NotAvailable reason={reason} />}
      </p>
      {at?.beyond ? <p className="text-center text-[13px] text-ink-faint">Beyond the {at.beyond === 'low' ? 'low' : 'high'} end of this scale</p> : null}
      {plain ? <p className="mx-auto mt-1 max-w-[17.5rem] text-center text-[13px] text-ink-soft">{plain}</p> : null}
    </div>
  );
}
