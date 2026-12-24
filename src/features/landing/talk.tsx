'use client';
import { PanelRight } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Companies, Panel } from './board-view';
import type { LandingData } from './data';

/** Three plain orders, each carried out on the same board by the code that does it in the app. */
export function Talk({ talk }: { talk: NonNullable<LandingData['talk']> }) {
  const [at, setAt] = useState<number | null>(talk.orders.length - 1);
  const order = at === null ? null : talk.orders[at]!;
  const board = order?.board ?? talk.board;
  const block = board.blocks[0];
  if (!block) return null;
  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-10">
      <div>
        <p className="text-sm font-semibold">Say one of these</p>
        <ul className="mt-2 flex flex-wrap gap-2 lg:flex-col lg:items-start">
          {talk.orders.map((o, i) => <li key={o.text}><button type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={cn('min-h-11 rounded-lg rounded-br-sm px-3.5 text-left text-[0.9375rem] sm:min-h-9', i === at ? 'bg-pen text-on-pen' : 'bg-sunken hover:bg-pen-wash')}>{o.text}</button></li>)}
        </ul>
        <div className="mt-4 flex min-h-20 flex-wrap items-center gap-x-3 gap-y-1 text-sm lg:block">
          <div role="status">{order ? order.changes.map((c) => <p key={c} className="flex items-start gap-2"><PanelRight aria-hidden className="mt-0.5 size-4 shrink-0 text-pen" /><span>{c}</span></p>) : <p className="text-ink-soft">Back to how the board was.</p>}</div>
          {order ? <Button variant="quiet" size="sm" className="-ml-3 max-lg:ml-0" onClick={() => setAt(null)}>Undo</Button> : null}
        </div>
      </div>
      <div className="@container min-w-0 rounded-xl bg-sunken p-3 sm:p-4">
        <div className="mb-3"><Companies board={board} /></div>
        <Panel key={at ?? 'start'} block={block} board={board} className={at === null ? undefined : 'mark-changed'} />
      </div>
    </div>
  );
}
