'use client';
import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface ScreenRowView { id: string; values: Record<string, number | null>; row: ReactNode }
export interface ScreenRule { key: string; above: number; label: string }
/** Conditions you can switch on. Rows arrive drawn, so this only decides which ones stay. */
export function ScreenGlimpse({ rows, rules, head }: { rows: readonly ScreenRowView[]; rules: readonly ScreenRule[]; head: ReactNode }) {
  const [on, setOn] = useState<readonly string[]>([rules[0]!.key]);
  const active = rules.filter((r) => on.includes(r.key));
  const left = rows.filter((r) => active.every((a) => { const v = r.values[a.key]; return v != null && v > a.above; }));
  return (
    <div>
      <div role="group" aria-label="Conditions" className="flex flex-wrap gap-2">
        {rules.map((r) => {
          const pressed = on.includes(r.key);
          return (
            <button key={r.key} type="button" aria-pressed={pressed} onClick={() => setOn(pressed ? on.filter((k) => k !== r.key) : [...on, r.key])}
              className={cn('inline-flex min-h-11 items-center gap-2 rounded-full border px-4 font-semibold sm:min-h-10', pressed ? 'border-pen bg-pen text-on-pen' : 'border-rule-strong bg-surface text-ink hover:bg-sunken')}>
              <svg aria-hidden viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d={pressed ? 'm2.5 8.5 3.5 3.5 7.5-8' : 'M8 2.5v11M2.5 8h11'} /></svg>{r.label}
            </button>
          );
        })}
      </div>
      <p aria-live="polite" className="mt-4 mb-2 font-display text-2xl">{left.length} of {rows.length} companies{active.length ? ' match' : ''}</p>
      {left.length ? head : null}
      {left.length ? <ul className="border-t border-rule-strong">{left.map((r) => <li key={r.id} className="border-b border-rule">{r.row}</li>)}</ul> : <p className="border-y border-rule py-6 text-ink-soft">No company we hold passes all of these. Switch one off.</p>}
    </div>
  );
}
