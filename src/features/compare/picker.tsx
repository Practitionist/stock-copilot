'use client';
import { X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { buttonClasses } from '@/components/ui/button';
import type { InstrumentRef } from '@/contracts';
import { compareHref, MAX_COMPANIES } from './url';

export function ComparePicker({ chosen }: { chosen: InstrumentRef[] }) {
  const router = useRouter();
  const [round, setRound] = useState(0);
  const ids = chosen.map((c) => c.id);
  const go = (next: string[]) => router.push(compareHref(next), { scroll: false });
  return (
    <div className="flex flex-col gap-3">
      {chosen.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {chosen.map((c) => (
            <li key={c.id}>
              <button type="button" className={buttonClasses('secondary', 'sm', 'max-w-full')} onClick={() => go(ids.filter((id) => id !== c.id))} aria-label={`Remove ${c.name} from the comparison`}>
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
