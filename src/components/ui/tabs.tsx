'use client';
import { Tabs as Base } from '@base-ui/react/tabs';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface TabItem { value: string; label: ReactNode; content: ReactNode }
export interface TabsProps { tabs: readonly TabItem[]; label: string; defaultValue?: string; value?: string; onValueChange?: (value: string) => void; className?: string }

/** Underlined tabs on a rule. The list scrolls sideways on narrow screens; panels may be server-rendered. */
export function Tabs({ tabs, label, defaultValue, value, onValueChange, className }: TabsProps) {
  return (
    <Base.Root defaultValue={defaultValue ?? tabs[0]?.value} value={value} onValueChange={(v) => onValueChange?.(String(v))} className={className}>
      <Base.List aria-label={label} activateOnFocus className="flex max-w-full gap-1 overflow-x-auto border-b border-rule">
        {tabs.map((t) => (
          <Base.Tab key={t.value} value={t.value} className={cn('min-h-11 shrink-0 border-b-2 border-transparent px-3 font-semibold whitespace-nowrap text-ink-soft hover:text-ink focus-visible:-outline-offset-2 data-active:border-pen data-active:text-ink')}>
            {t.label}
          </Base.Tab>
        ))}
      </Base.List>
      {tabs.map((t) => <Base.Panel key={t.value} value={t.value} className="pt-4">{t.content}</Base.Panel>)}
    </Base.Root>
  );
}
