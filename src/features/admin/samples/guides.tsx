'use client';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useHydrated } from '@/components/shell/use-hydrated';
import { Button } from '@/components/ui/button';
import { textLink } from '@/components/ui/styles';
import { api, useAction } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import type { SampleGuideView } from '@/server/samples';

export function SampleGuides({ samples }: { samples: readonly SampleGuideView[] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const action = useAction();
  const [chosen, setChosen] = useState('');
  const start = (key: string) => {
    setChosen(key);
    void action.run(async () => { const { id } = await api<{ id: string }>('/api/lenses/samples', 'POST', { sample: key }); router.push(`/admin/lenses/${id}`); });
  };
  return (
    <ul className="border-t border-rule">
      {samples.map((s) => (
        <li key={s.key} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-b border-rule py-3">
          <div className="min-w-0 flex-1 basis-72">
            <h3 className="text-lg">{s.title}</h3>
            <p className="max-w-prose text-ink-soft">{s.description}</p>
            <details className="group">
              <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-semibold text-pen sm:min-h-8"><ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-90" />Read it<span className="sr-only">: {s.title}</span></summary>
              <p className="max-w-prose pb-2 break-words whitespace-pre-wrap">{s.body}</p>
            </details>
            {chosen === s.key ? <ErrorText>{action.error}</ErrorText> : null}
          </div>
          {s.lensId
            ? <p className="flex min-h-11 items-center text-sm sm:min-h-10"><span>Already in your guides. <Link href={`/admin/lenses/${s.lensId}`} className={textLink}>Open it<span className="sr-only">: {s.title}</span></Link></span></p>
            : <Button variant="secondary" pending={action.pending && chosen === s.key} disabled={!hydrated || action.pending} onClick={() => start(s.key)}>Use this sample<span className="sr-only">: {s.title}</span></Button>}
        </li>
      ))}
    </ul>
  );
}
