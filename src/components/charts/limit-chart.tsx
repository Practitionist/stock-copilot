'use client';
import { useState, type PointerEvent } from 'react';
import { StatusMark } from '@/components/data/status-mark';
import type { ThesisStatusValue } from '@/contracts';
import { formatByUnit } from '@/lib/format';
import { cn } from '@/lib/utils';
import { checkLimit, pastInWords, type Limit } from './geometry/scale';
import { LineArea, lineScale, type LineAreaProps } from './line-area';

export interface LimitChartProps extends Omit<LineAreaProps, 'limit' | 'overlay' | 'include' | 'series'> {
  series: LineAreaProps['series'][number];
  initial: Limit;
  /** Ends of the drag, in the chart's unit. */
  min: number; max: number; step?: number;
  /** In a client component you can keep the limit yourself. */
  onLimitChange?: (value: number) => void;
  /** Keep the limit in the parent, for example when a number field moves the same line. It may be outside `min` and `max`. */
  value?: number;
  /** From a client component: the status under the parent's own rule, when it has more states than held and broken. */
  statusOf?: (value: number) => ThesisStatusValue | 'NO_DATA';
  /** "at or above", when "above" is not exact enough. */
  words?: string;
  /** False when the parent already says the result in words. */
  summary?: boolean;
}
const LATEST = { null: 'NO_DATA', true: 'INTACT', false: 'BROKEN' } as const;
/** Drag the line, or use the arrow keys, and watch the reason hold or break. Uses only the figures on the chart. */
export function LimitChart({ series, initial, min, max, step = 0.5, onLimitChange, value: held, statusOf, words: side, summary = true, ...chart }: LimitChartProps) {
  const [own, setOwn] = useState(initial.value);
  const value = held ?? own;
  const limit = { ...initial, value };
  const { unit, currency = 'INR', height = 260, periods } = chart;
  const scale = lineScale({ series: [series], limit, include: [min, max], area: chart.area, height });
  const show = (v: number) => formatByUnit(v, unit, currency);
  const set = (v: number) => {
    const next = Number(Math.min(max, Math.max(min, Math.round(v / step) * step)).toFixed(4));
    if (next !== value) { setOwn(next); onLimitChange?.(next); }
  };
  const drag = (e: PointerEvent<HTMLButtonElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.parentElement!.getBoundingClientRect();
    set(scale.invert(e.clientY - box.top));
  };
  const status = statusOf?.(value) ?? LATEST[String(checkLimit(series.values, limit).latest) as keyof typeof LATEST];
  const words = pastInWords(series.values, periods, limit);
  const box = { NO_DATA: 'border-rule-strong bg-sunken', DRAFT: 'border-rule-strong bg-sunken', ARCHIVED: 'border-rule-strong bg-sunken', INTACT: 'border-up bg-up-wash', WATCH: 'border-warn bg-warn-wash', BROKEN: 'border-down bg-down-wash' }[status];
  return (
    <div>
      {summary ? <p className={cn('mb-4 flex min-h-12 flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-r-md border-l-4 py-2 pr-3 pl-3 transition-colors', box)} aria-live="polite">
        <span className="font-display text-xl">{series.name} stays {side ?? limit.holds} {show(value)}</span>
        <StatusMark status={status} className="text-lg" />
        <span className="w-full text-sm text-ink-soft">{words}</span>
      </p> : null}
      <LineArea {...chart} series={[series]} limit={limit} include={[min, max]} overlay={(
        <button type="button" role="slider" aria-orientation="vertical" aria-label={`Move your limit for ${series.name.toLowerCase()}`}
          aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${show(value)}. ${words}`}
          className="absolute -right-13 z-20 flex h-11 w-13 -translate-y-1/2 cursor-ns-resize touch-none items-center justify-center rounded-full"
          style={{ top: scale.y(value) }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={drag}
          onKeyDown={(e) => {
            const by = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: step * 5, PageDown: -step * 5 }[e.key];
            if (by != null) { e.preventDefault(); set(value + by); }
            else if (e.key === 'Home') { e.preventDefault(); set(min); } else if (e.key === 'End') { e.preventDefault(); set(max); }
          }}>
          <span aria-hidden className="flex h-7 w-11 items-center justify-center rounded-full bg-pen text-on-pen shadow-sm">
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 6 3-3 3 3M5 10l3 3 3-3" /></svg>
          </span>
        </button>
      )} />
      <p className="mt-2 text-sm text-ink-soft">Drag the blue handle, or focus it and use the arrow keys.</p>
    </div>
  );
}
