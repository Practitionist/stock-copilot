'use client';
import { useState } from 'react';
import { CitationMark } from '@/components/data/citation-mark';
import { AiDisclosure } from '@/components/data/notes';
import { Button } from '@/components/ui/button';
import type { Citation } from '@/contracts';
import { errorText, request } from '@/features/copilot/http';

interface Explained { explanation: { text: string; citationIds: string[] }[]; citations: Citation[]; explanationUnavailable: string | null }

/** Optional AI comments on a comparison that code has already made. Each comment is checked against the filings before it is shown. */
export function ExplainChanges({ olderFilingId, newerFilingId, disclosure }: { olderFilingId: string; newerFilingId: string; disclosure: string }) {
  const [state, setState] = useState<{ pending: boolean; result: Explained | null; error: string | null }>({ pending: false, result: null, error: null });
  const run = async () => {
    setState({ pending: true, result: null, error: null });
    try { setState({ pending: false, error: null, result: await request<Explained>('/api/copilot/diff', { body: { olderFilingId, newerFilingId, explain: true } }) }); } catch (e) { setState({ pending: false, result: null, error: errorText(e) }); }
  };
  const { result } = state;
  const byId = new Map(result?.citations.map((c) => [c.id, c]));
  const numbers = new Map([...byId.keys()].map((id, i) => [id, i + 1]));
  return (
    <div className="mt-4" aria-live="polite">
      {result?.explanation.length ? (
        <>
          <h4 className="text-base font-semibold">What stands out</h4>
          <ul className="mt-1 list-disc space-y-2 pl-5">
            {result.explanation.map((p) => <li key={p.text}>{p.text}{p.citationIds.map((id) => { const c = byId.get(id); return c ? <span key={id}> <CitationMark citation={c} n={numbers.get(id)!} /></span> : null; })}</li>)}
          </ul>
          <AiDisclosure className="mt-3" text={disclosure} />
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button variant="secondary" pending={state.pending} onClick={() => void run()}>Ask AI what stands out</Button>
          <p className="text-sm text-ink-soft">{state.pending ? 'Reading the changes. This can take a minute.' : 'This does not use your allowance.'}</p>
        </div>
      )}
      {state.error ?? result?.explanationUnavailable ? <p role="alert" className="mt-2 text-ink-soft">{state.error ?? result?.explanationUnavailable}</p> : null}
    </div>
  );
}
