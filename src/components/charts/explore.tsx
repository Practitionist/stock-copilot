'use client';
import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { nearest, type Box } from './geometry/nearest';
import { useReveal } from './use-reveal';

export interface ReadKey { name: string; /** CSS colour. Leave out when the figure has no mark of its own. */ color?: string; shape?: 'bar' | 'line' | 'dashed'; /** Words, not a figure: they take the full width of a phone and up to two lines. */ words?: boolean }
export interface ReadRow { label: string; cells: readonly { text: string; reason?: string | null }[]; color?: string }
export interface ExploreProps {
  /** Name for screen readers: what the arrow keys move through. */
  label: string;
  keys: readonly ReadKey[];
  rows: readonly ReadRow[];
  /** Marks to point at. Without them the plot is split into one equal band per row. */
  boxes?: readonly Box[];
  highlight?: 'band' | 'line' | 'box';
  /** Row shown when nothing is pointed at. Null shows `hint` instead. */
  idle?: number | null;
  /** Said beside the idle row, for example "latest". */
  idleWord?: string;
  hint?: string;
  onPick?: (index: number) => void;
  height: number;
  style?: CSSProperties;
  /** Room above the plot, for the unit or a label over the tallest mark. */
  above?: number;
  /** Room under the plot for the axis. */
  below?: number;
  /** Sits over the plot and handles its own input (the draggable limit). */
  overlay?: ReactNode;
  children: ReactNode;
}

function Swatch({ color, shape }: { color?: string; shape?: ReadKey['shape'] }) {
  if (!color) return null;
  if (shape === 'dashed') return <span aria-hidden className="flex w-4 shrink-0 justify-between self-center">{[0, 1].map((i) => <span key={i} className="h-[3px] w-1.5 rounded-full" style={{ background: color }} />)}</span>;
  return <span aria-hidden className={cn('inline-block shrink-0 self-center', shape === 'line' ? 'h-[3px] w-4 rounded-full' : 'size-2.5 rounded-[2px]')} style={{ background: color }} />;
}

/**
 * The reading instrument on every chart. The key doubles as the readout, in a fixed place above the plot, so nothing
 * covers the marks under a finger and nothing moves. Mouse, touch, and arrow keys all set the same position.
 */
export function Explore({ label, keys, rows, boxes, highlight = 'band', idle = rows.length - 1, idleWord = boxes ? undefined : 'latest', hint, onPick, height, style, above = 0, below = 28, overlay, children }: ExploreProps) {
  const ref = useReveal<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const count = rows.length;
  const held = active != null && active < count ? active : null;
  const shown = held ?? idle;
  const row = shown == null ? null : rows[shown];
  const hasReasons = rows.some((r) => r.cells.some((c) => c.reason));

  const locate = (e: PointerEvent<HTMLDivElement>): number | null => {
    const r = e.currentTarget.getBoundingClientRect();
    if (boxes) return nearest(boxes, e.clientX - r.left, e.clientY - r.top, r.width);
    return Math.max(0, Math.min(count - 1, Math.floor(((e.clientX - r.left) / r.width) * count)));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const from = held ?? (idle ?? -1);
    const to = { ArrowRight: from + 1, ArrowUp: from + 1, ArrowLeft: from - 1, ArrowDown: from - 1, Home: 0, End: count - 1 }[e.key];
    if (to != null) { e.preventDefault(); setActive(Math.max(0, Math.min(count - 1, to))); }
    else if (e.key === 'Escape') setActive(null);
    else if ((e.key === 'Enter' || e.key === ' ') && onPick && held != null) { e.preventDefault(); onPick(held); }
  };
  const said = row ? `${row.label}: ${row.cells.map((c, i) => `${keys[i]?.name ?? ''} ${c.text}`.trim()).join(', ')}` : hint ?? 'Nothing selected';
  const box = held != null ? boxes?.[held] : undefined;

  return (
    <div ref={ref} className="viz" style={style}>
      <div aria-hidden className="mb-4">
        <p className="mb-1 flex min-h-5 items-center gap-1.5 text-sm leading-5 font-semibold">
          {row ? <>{row.color ? <Swatch color={row.color} /> : null}{row.label}{held == null && idleWord ? <span className="font-normal text-ink-faint">{idleWord}</span> : null}</> : <span className="font-normal text-ink-soft">{hint}</span>}
        </p>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 sm:flex sm:flex-wrap">
          {keys.map((k, i) => (
            <div key={k.name} className={cn('min-w-0 sm:min-w-[7rem]', k.words && 'max-sm:col-span-2')}>
              <dt className="flex items-center gap-1.5 text-[13px] leading-5 text-ink-soft"><Swatch color={k.color} shape={k.shape} />{k.name}</dt>
              <dd className={cn('min-h-6 text-[17px] leading-6 font-semibold', k.words ? 'line-clamp-2 break-words max-sm:min-h-12' : 'whitespace-nowrap', row?.cells[i]?.text === 'Not available' && 'text-[15px] font-normal text-ink-faint')}>{row?.cells[i]?.text ?? '\u00a0'}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="viz-box" style={{ paddingTop: above, paddingBottom: below }}>
        <div className="relative">
          <div
            role="slider" tabIndex={0} aria-label={`${label}. Use the arrow keys to read each value`}
            aria-valuemin={1} aria-valuemax={Math.max(1, count)} aria-valuenow={(shown ?? 0) + 1} aria-valuetext={said}
            className={cn('relative touch-pan-y outline-offset-4', onPick ? 'cursor-pointer' : 'cursor-crosshair')} style={{ height }}
            onPointerMove={(e) => setActive(locate(e))}
            onPointerDown={(e) => setActive(locate(e))}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setActive(null); }}
            onClick={() => { if (held != null) onPick?.(held); }}
            onKeyDown={onKeyDown} onBlur={() => setActive(null)}
          >
            {held != null && !boxes ? (
              highlight === 'line'
                ? <span aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-ink-soft" style={{ left: `${((held + 0.5) / count) * 100}%` }} />
                : <span aria-hidden className="pointer-events-none absolute -inset-y-2 rounded-sm" style={{ left: `${(held / count) * 100}%`, width: `${100 / count}%`, background: 'var(--viz-focus)' }} />
            ) : null}
            <div aria-hidden className="absolute inset-0">{children}</div>
            {box ? <span aria-hidden className="pointer-events-none absolute z-10 rounded-[3px] outline-2 outline-ink" style={{ left: `${box.x}%`, width: `${box.w}%`, top: box.y, height: box.h }} /> : null}
          </div>
          {overlay}
        </div>
      </div>
      {hasReasons ? <p aria-hidden className="min-h-5 text-[13px] text-ink-faint">{held != null ? row?.cells.find((c) => c.reason)?.reason : null}</p> : null}
    </div>
  );
}
