'use client';
import { useState } from 'react';
import { EvidenceList } from '@/components/data/evidence-list';
import { cn } from '@/lib/utils';
import type { LandingData } from './data';

/** Pick a figure and its source opens beside it, with the same words as in the app. */
export function Sources({ facts }: { facts: LandingData['facts'] }) {
  const [at, setAt] = useState(Math.min(1, facts.length - 1));
  const open = facts[at]!;
  return (
    <div className="grid gap-4 md:grid-cols-2 md:gap-8">
      <ul className="divide-y divide-rule border-y border-rule">
        {facts.map(({ company, label, fact }, i) => (
          <li key={fact.id}>
            <button type="button" aria-pressed={i === at} onClick={() => setAt(i)} className="flex w-full items-center justify-between gap-4 py-3.5 text-left hover:bg-sunken">
              <span className="min-w-0"><span className="block font-semibold">{company}</span><span className="block text-sm text-ink-soft">{label}</span></span>
              <span className="flex shrink-0 items-center gap-1.5"><span className="font-display text-2xl font-semibold sm:text-3xl">{fact.display}</span>
                <span aria-hidden className={cn('tabular inline-flex h-5 min-w-5 items-center justify-center self-start rounded-sm bg-marker px-1 text-[13px] leading-none font-semibold text-on-marker', i === at && 'outline-2 outline-offset-1 outline-pen')}>{i + 1}</span>
                <span className="sr-only">, open source {i + 1}</span></span>
            </button>
          </li>
        ))}
      </ul>
      <div role="region" aria-label="Source" aria-live="polite" className="panel self-start p-5"><EvidenceList citations={[open.fact]} numbers={{ [open.fact.id]: at + 1 }} /></div>
    </div>
  );
}
