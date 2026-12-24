import { formatPercent, type CurrencyCode, type UnitKind } from '@/lib/format';
import { cn } from '@/lib/utils';
import { amount } from './amount';
import { Explore } from './explore';
import { shares } from './geometry/bars';
import { textWidth } from './geometry/scale';
import { colorVar, type ChartColor } from './types';

export interface Segment { name: string; value: number | null; color?: ChartColor; reason?: string | null }
export interface SegmentBarProps { label: string; segments: readonly Segment[]; unit: UnitKind; currency?: CurrencyCode }
/** One whole in up to six parts, each printed with its share where it fits. */
export function SegmentBar({ label, segments, unit, currency }: SegmentBarProps) {
  const { parts, left } = shares(segments.map((s) => s.value));
  const color = (i: number) => colorVar(segments[i]!.color ?? (((i % 7) + 1) as ChartColor));
  if (parts.length === 0) return <p className="text-ink-soft">There are no amounts to divide up.</p>;
  return (
    <div>
      <Explore label={label} height={56} below={6} idle={0} highlight="box"
        keys={[{ name: 'Share' }, { name: 'Amount' }]}
        boxes={parts.map((p) => ({ x: p.from, y: 22, w: p.share, h: 34 }))}
        rows={parts.map((p) => ({ label: segments[p.index]!.name, color: color(p.index), cells: [{ text: formatPercent(p.share) }, { text: amount(segments[p.index]!.value, unit, currency) }] }))}>
        <div className="viz-grow-x absolute inset-x-0 top-[22px] h-[34px]">
          {parts.map((p, i) => <span key={p.index} className={cn('absolute inset-y-0', i === 0 && 'rounded-l-[4px]', i === parts.length - 1 && 'rounded-r-[4px]')} style={{ left: `${p.from}%`, width: i === parts.length - 1 ? `${p.share}%` : `calc(${p.share}% - 2px)`, background: color(p.index) }} />)}
        </div>
        {parts.map((p) => {
          const text = formatPercent(p.share, { digits: 0 });
          const room = textWidth(text) + 4;
          return room > (p.share / 100) * 480 ? null : <span key={p.index} className={cn('viz-label viz-strong absolute top-1', room > (p.share / 100) * 320 && 'viz-wide')} style={{ left: `${p.from}%` }}>{text}</span>;
        })}
      </Explore>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">
        {parts.map((p) => <li key={p.index} className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: color(p.index) }} />{segments[p.index]!.name}</li>)}
      </ul>
      {left.length ? <p className="mt-2 text-[13px] text-ink-faint">Left out: {left.map((i) => `${segments[i]!.name} (${segments[i]!.reason ?? (segments[i]!.value == null ? 'not available' : 'below zero')})`).join(', ')}. Shares are of the parts shown.</p> : null}
    </div>
  );
}
