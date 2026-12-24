'use client';
import { useEffect, useState } from 'react';
import { popupBase } from '@/components/ui/styles';
import type { InstrumentRef } from '@/contracts';
import { shortName } from '@/features/company/name';
import { cn } from '@/lib/utils';
import type { Action, Token } from './composer-tokens';
import { request } from './http';

export type Option = { key: string; label: string; hint: string } & ({ company: InstrumentRef } | { action: Action['id'] });

/** What can be picked for the "@" or "/" being typed. Companies come from the same search as everywhere else. */
export function useOptions(token: Token | null, actions: readonly Action[], own: readonly string[]): { options: Option[]; status: string | null } {
  const [found, setFound] = useState<{ query: string; items: InstrumentRef[]; failed: boolean }>({ query: '', items: [], failed: false });
  const query = token?.kind === 'company' ? token.query.trim() : '';
  useEffect(() => {
    if (!query) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      request<{ results?: InstrumentRef[] } | InstrumentRef[]>(`/api/search?q=${encodeURIComponent(query)}`, { signal: abort.signal })
        .then((r) => setFound({ query, items: (Array.isArray(r) ? r : r.results ?? []).slice(0, 6), failed: false }))
        .catch(() => { if (!abort.signal.aborted) setFound({ query, items: [], failed: true }); });
    }, 150);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [query]);
  if (!token) return { options: [], status: null };
  if (token.kind === 'action') return { options: actions.map((a) => ({ key: a.id, label: a.label, hint: a.hint, action: a.id })), status: null };
  if (!query) return { options: [], status: 'Type a company name or symbol' };
  if (found.query !== query) return { options: [], status: 'Searching' };
  // "@Infosys and" is no longer a name being typed, so an empty list closes by itself.
  if (!found.items.length) return { options: [], status: found.failed ? 'Search is not available right now' : query.includes(' ') ? null : 'No company matches that' };
  return { options: found.items.map((company) => ({ key: company.id, label: shortName(company), hint: `${company.exchange} ${company.symbol}${own.includes(company.id) ? ' · from your report' : company.coverage ? '' : ' · no figures yet'}`, company })), status: null };
}

export function OptionList({ id, label, options, status, active, above, onHover, onPick }: { id: string; label: string; options: readonly Option[]; status: string | null; active: number; above: boolean; onHover: (i: number) => void; onPick: (o: Option) => void }) {
  if (!options.length && !status) return null;
  return (
    <div className={cn(popupBase, 'absolute inset-x-0 z-30 overflow-hidden p-1.5', above ? 'bottom-full mb-2' : 'top-full mt-2')}>
      {status ? <p role="status" className="px-2.5 py-1.5 text-sm text-ink-soft">{status}</p> : null}
      {options.length ? (
        <ul id={id} role="listbox" aria-label={label}>
          {options.map((o, i) => (
            <li
              key={o.key} id={`${id}-${i}`} role="option" aria-selected={i === active} onPointerMove={() => onHover(i)}
              // The text box must keep the cursor.
              onPointerDown={(e) => { e.preventDefault(); onPick(o); }}
              className={cn('flex min-h-11 cursor-pointer items-baseline gap-3 rounded-md px-2.5 py-2 text-sm sm:min-h-9', i === active && 'bg-pen-wash')}
            >
              <span className="shrink-0 font-semibold">{o.label}</span><span className="min-w-0 truncate text-ink-soft">{o.hint}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
