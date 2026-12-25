import { ExternalLink } from 'lucide-react';
import type { Citation } from '@/contracts';
import { formatDate } from '@/lib/format';
import { howWorkedOut } from '@/lib/glossary';
import { sourceLabel } from '@/lib/source-label';
import { QuoteText } from './quote-text';
import { externalUrl } from './safe-url';

const LICENCE_NOTE: Partial<Record<Citation['provenance']['licence'], string>> = {
  TEST: 'Test data, not a real figure.', USER: 'From your own document.', UNLICENSED: 'Unlicensed source, for development only.',
};

/** A document read from a link opens at that page on the company's site. One that was uploaded opens from the person's own file. */
const pageLink = (c: Citation): string | null => {
  const { sourceUrl, licence } = c.provenance;
  if (c.type !== 'passage' || licence !== 'USER' || c.filingId === 'deleted') return sourceUrl;
  const page = c.page === null ? '' : `#page=${c.page}`;
  return sourceUrl ? `${sourceUrl}${page}` : `/api/documents/${encodeURIComponent(c.filingId)}/file?show=1${page}`;
};
function SourceLink({ url, page }: { url: string | null; page: number | null }) {
  const safe = url?.startsWith('/api/') ? url : externalUrl(url);
  if (!safe) return null;
  return (
    <a href={safe} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 text-pen underline underline-offset-4 sm:min-h-8">
      {page === null ? 'Open the source' : `Open page ${page}`}<span className="sr-only"> in a new tab</span> <ExternalLink aria-hidden className="size-4" />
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
          <SourceLink url={pageLink(c)} page={c.type === 'passage' && c.provenance.licence === 'USER' ? c.page : null} />
        </li>
      ))}
    </ol>
  );
}
