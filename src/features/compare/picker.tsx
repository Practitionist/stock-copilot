'use client';
import { X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { buttonClasses } from '@/components/ui/button';
import type { InstrumentRef } from '@/contracts';
import { compareHref, MAX_COMPANIES } from './url';

export function ComparePicker({ chosen }: { chosen: InstrumentRef[] }) {
  const router = useRouter();
  const [round, setRound] = useState(0);
  const ids = chosen.map((c) => c.id);
  const box = useRef<HTMLDivElement>(null);
  /** The company whose button gets the keyboard once the removed one is gone, or the search box after the last. */
  const next = useRef<string | null>(null);
  const shown = ids.join();
  useEffect(() => {
    if (next.current === null) return;
    box.current?.querySelector<HTMLElement>(next.current ? `[data-company="${CSS.escape(next.current)}"]` : 'input:not([type=hidden])')?.focus();
    next.current = null;
  }, [shown]);
  const remove = (id: string) => { const at = ids.indexOf(id); next.current = ids[at + 1] ?? ids[at - 1] ?? ''; go(ids.filter((x) => x !== id)); };
  const go = (next: string[]) => router.push(compareHref(next), { scroll: false });
  return (
    <div ref={box} className="flex flex-col gap-3">
      {chosen.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {chosen.map((c) => (
            <li key={c.id}>
              <button type="button" data-company={c.id} className={buttonClasses('secondary', 'sm', 'max-w-full')} onClick={() => remove(c.id)} aria-label={`Remove ${c.name} from the comparison`}>
                <span className="truncate">{c.name}</span><X aria-hidden className="size-4 shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {chosen.length < MAX_COMPANIES ? (
        // A new key clears the box after each pick.
        <CompanySearch key={round} label="Add a company" hideLabel={false} className="max-w-md" onSelect={(i) => { setRound(round + 1); if (!ids.includes(i.id)) go([...ids, i.id]); }} />
      ) : <p className="text-sm text-ink-soft">That is {MAX_COMPANIES}, the most you can compare at once. Remove one to add another.</p>}
    </div>
  );
}
