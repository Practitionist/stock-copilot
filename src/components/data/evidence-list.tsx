import { ExternalLink } from 'lucide-react';
import type { Citation } from '@/contracts';
import { formatDate } from '@/lib/format';
import { howWorkedOut } from '@/lib/glossary';
import { sourceLabel } from '@/lib/source-label';
import { QuoteText } from './quote-text';
import { externalUrl } from './safe-url';

const LICENCE_NOTE: Partial<Record<Citation['provenance']['licence'], string>> = {
  TEST: 'Test data, not a real figure.', USER: 'From a document you uploaded.', UNLICENSED: 'Unlicensed source, for development only.',
};

function SourceLink({ url }: { url: string | null }) {
  const safe = externalUrl(url);
  if (!safe) return null;
  return (
    <a href={safe} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 text-pen underline underline-offset-4 sm:min-h-8">
      Open the source<span className="sr-only"> in a new tab</span> <ExternalLink aria-hidden className="size-4" />
    </a>
  );
}

/** The evidence itself: the quoted passage or the computed figure, with where it came from. */
export function EvidenceList({ citations, numbers, activeId }: { citations: readonly Citation[]; numbers?: Readonly<Record<string, number>>; activeId?: string }) {
  if (citations.length === 0) return <p className="text-ink-soft">No sources are attached.</p>;
  return (
    <ol className="divide-y divide-rule">
      {citations.map((c, i) => (
        <li key={c.id} aria-current={c.id === activeId || undefined} className="py-4 first:pt-0 last:pb-0">
          <p className="flex items-baseline gap-2 font-semibold">
            <span className="tabular rounded-sm bg-marker px-1.5 text-[13px] text-on-marker">{numbers?.[c.id] ?? i + 1}</span>
            <span className="min-w-0 break-words">{c.type === 'passage' ? c.filingTitle : c.label}</span>
          </p>
          {c.type === 'passage' ? (
            <>
              <p className="mt-1 text-[13px] text-ink-faint">
                {[c.page == null ? null : `Page ${c.page}`, c.section].filter(Boolean).join(' · ') || 'Page not recorded'}
              </p>
              <blockquote className="mt-2 border-l-2 border-rule-strong pl-3 break-words">
                <QuoteText quote={c.context ?? c.quote} marks={c.marks ?? [c.quote]} />
              </blockquote>
            </>
          ) : (
            <>
              <p className="tabular mt-1 text-xl">{c.display}</p>
              <p className="text-[13px] text-ink-faint">{howWorkedOut(c)}</p>
            </>
          )}
          <p className="mt-2 text-[13px] text-ink-soft">{sourceLabel(c.provenance.source)}, as of {formatDate(c.provenance.asOf)}</p>
          {LICENCE_NOTE[c.provenance.licence] ? <p className="text-[13px] text-warn">{LICENCE_NOTE[c.provenance.licence]}</p> : null}
          <SourceLink url={c.provenance.sourceUrl} />
        </li>
      ))}
    </ol>
  );
}
