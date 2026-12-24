'use client';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { Scatter, type ScatterProps } from './scatter';

export interface ScatterPickerProps extends Omit<ScatterProps, 'selected' | 'onToggle'> { selected?: readonly string[]; defaultSelected?: readonly string[]; onSelectedChange?: (ids: string[]) => void; max?: number }
/** Choose companies on the chart or from the list. Both do the same thing, so nobody has to hit a dot. */
export function ScatterPicker({ selected, defaultSelected = [], onSelectedChange, max = 5, ...chart }: ScatterPickerProps) {
  const [own, setOwn] = useState<readonly string[]>(defaultSelected);
  const ids = selected ?? own;
  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : ids.length < max ? [...ids, id] : [...ids];
    setOwn(next); onSelectedChange?.(next);
  };
  return (
    <div>
      <Scatter {...chart} selected={ids} onToggle={toggle} />
      <fieldset className="mt-4 border-t border-rule pt-3">
        <legend className="float-left mr-4 text-sm font-semibold">Or choose from the list</legend>
        <p className="text-sm text-ink-soft" aria-live="polite">{ids.length} of {max} selected</p>
        <div className="clear-both mt-2 flex max-h-44 flex-wrap gap-2 overflow-y-auto p-0.5">
          {chart.points.map((p) => {
            const on = ids.includes(p.id);
            return (
              <button key={p.id} type="button" aria-pressed={on} disabled={!on && ids.length >= max} onClick={() => toggle(p.id)}
                className={cn('min-h-11 rounded-md border px-3 text-sm sm:min-h-8', on ? 'border-pen bg-pen-wash font-semibold text-pen' : 'border-rule-strong text-ink-soft hover:text-ink disabled:border-rule disabled:text-ink-faint')}>
                {on ? <span aria-hidden>✓ </span> : null}{p.label}
              </button>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
