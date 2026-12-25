'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useId, useState } from 'react';
import { Combobox } from '@/components/ui/combobox';
import { useEarlyInput } from './use-early-input';
import type { InstrumentRef } from '@/contracts';
import { isinNote } from '@/lib/isin';
import { securityTypes } from '@/lib/security-type';

export interface CompanySearchProps {
  /** Default is to open the company page. Pass this to use the search as a form picker. */
  onSelect?: (instrument: InstrumentRef) => void;
  /** The chosen company was taken out of the box or typed over. */
  onClear?: () => void;
  /** Hidden form field holding the selected instrument id. */
  name?: string;
  label?: string;
  hideLabel?: boolean;
  placeholder?: string;
  defaultValue?: InstrumentRef | null;
  className?: string;
}

function readResults(body: unknown): InstrumentRef[] {
  if (Array.isArray(body)) return body as InstrumentRef[];
  const record = (body ?? {}) as { results?: InstrumentRef[]; items?: InstrumentRef[]; instruments?: InstrumentRef[] };
  return record.results ?? record.items ?? record.instruments ?? [];
}
export const companyHref = (i: Pick<InstrumentRef, 'exchange' | 'symbol'>) => `/companies/${encodeURIComponent(i.exchange)}/${encodeURIComponent(i.symbol)}`;

export function CompanySearch({ onSelect, onClear, name, label = 'Search companies', hideLabel = true, placeholder = 'Search a company', defaultValue, className }: CompanySearchProps) {
  const router = useRouter();
  const early = useEarlyInput<HTMLDivElement>();
  const id = useId();
  const [query, setQuery] = useState('');
  const [state, setState] = useState<{ query: string; items: InstrumentRef[]; failed: boolean }>({ query: '', items: [], failed: false });
  const [selected, setSelected] = useState<InstrumentRef | null>(defaultValue ?? null);
  const q = query.trim();
  const loading = q.length > 0 && state.query !== q;
  /** The words Enter was pressed on before their results had arrived. */
  const [entered, setEntered] = useState('');

  const choose = (item: InstrumentRef | null) => {
    setSelected(item);
    setTypedOver(false);
    setEntered('');
    if (!item) return onClear?.();
    setQuery('');
    if (onSelect) onSelect(item);
    else { router.push(companyHref(item)); setSelected(null); }
  };
  /**
   * Words typed over a chosen company are not that company, until the box puts its name back by itself: it does so when
   * the person leaves without choosing. So the form always has what the box shows.
   */
  const [typedOver, setTypedOver] = useState(false);
  const typed = (words: string) => {
    setQuery(words);
    if (!onClear || !selected || typedOver === (words !== selected.name)) return;
    setTypedOver(!typedOver);
    if (typedOver) onSelect?.(selected); else onClear();
  };
  const arrived = useEffectEvent((words: string, items: InstrumentRef[]) => { if (entered === words && items[0]) choose(items[0]); });

  useEffect(() => {
    if (!q) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: abort.signal });
        if (!res.ok) throw new Error(String(res.status));
        const items = readResults(await res.json());
        setState({ query: q, items, failed: false });
        arrived(q, items);
      } catch {
        if (!abort.signal.aborted) setState({ query: q, items: [], failed: true });
      }
    }, 200);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [q]);

  const status = !q ? 'Type a company name or symbol.' : loading ? (entered === q ? 'Searching. The first match will be chosen.' : 'Searching…') : state.failed ? 'Search is not available right now. Try again in a moment.'
    : state.items.length === 0 ? isinNote(q) ?? 'No company matches that. We may not cover it yet.' : null;
  const types = securityTypes(state.items);

  return (
    <div ref={early} className="contents">
    <Combobox
      id={id} label={label} hideLabel={hideLabel} placeholder={placeholder} className={className} name={name} external
      onBareEnter={() => { if (loading) setEntered(q); else if (q && state.items[0]) choose(state.items[0]); }}
      items={q && !loading ? state.items : []} status={status} value={selected}
      getKey={(i) => i.id} getLabel={(i) => i.name}
      renderItem={(i) => (
        <span className="flex w-full min-w-0 items-baseline justify-between gap-3">
          <span className="min-w-0"><span className="block truncate">{i.name}</span>{types.has(i.id) ? <span className="block text-[13px] text-ink-soft">{types.get(i.id)}</span> : null}</span>
          <span className="shrink-0 text-[13px] text-ink-faint">{i.exchange} {i.symbol}</span>
        </span>
      )}
      onQueryChange={typed}
      onValueChange={choose}
    />
    </div>
  );
}
