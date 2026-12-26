import { LinkButton } from '@/components/ui/button';
import { textLink } from '@/components/ui/styles';
import { DOCUMENT_TYPE_NAMES, type DocumentView } from '@/contracts';
import { formatDate } from '@/lib/format';

export const askHref = (ids: readonly string[], question?: string): string => `/ask?${new URLSearchParams([...ids.map((id): [string, string] => ['doc', id]), ...(question ? [['q', question] as [string, string]] : [])])}`;
/** What it is, in one line. */
export const factsOf = (d: Pick<DocumentView, 'type' | 'company' | 'periodEnd' | 'date'>): string => [DOCUMENT_TYPE_NAMES[d.type], d.company?.name, d.periodEnd ? `period to ${formatDate(d.periodEnd)}` : null, d.date ? `dated ${formatDate(d.date)}` : null].filter(Boolean).join(' · ');

/** The page on the company's own site, or in the person's own file. */
export const pageHref = (d: Pick<DocumentView, 'id' | 'sourceUrl'>, page: number | null): string => `${d.sourceUrl ?? `/api/documents/${encodeURIComponent(d.id)}/file?show=1`}${page === null ? '' : `#page=${page}`}`;

/** A few sentences of the document itself. */
export function OpeningPoints({ document: d }: { document: DocumentView }) {
  if (!d.opening.points.length) {
    return <p className="max-w-prose text-ink-soft">{d.type === 'ANNUAL_REPORT' ? 'An annual report is too long to sum up in a few sentences without leaving out what matters. Ask about the part you want.' : 'We found no short passages to show first. You can still ask about it.'}</p>;
  }
  return (
    <>
      <dl className="divide-y divide-rule border-y border-rule">
        {d.opening.points.map((p) => (
          <div key={p.quote} className="py-3 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
            <dt className="font-semibold">{p.about}</dt>
            <dd><q className="break-words">{p.quote.replace(/^(?:[•■▪●○◦‣✓➢–-]\s*|\*\s+)/, '')}</q><span className="mt-0.5 block text-[13px] text-ink-faint">{p.who ? `${p.who}, ` : ''}<a href={pageHref(d, p.page)} target="_blank" rel="noreferrer" className={textLink}>page {p.page}<span className="sr-only"> in a new tab</span></a></span></dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[13px] text-ink-faint">Sentences copied from the document and picked by fixed rules. They are not a summary, and nobody has judged them.</p>
    </>
  );
}

export function FirstQuestions({ document: d }: { document: DocumentView }) {
  return <div className="flex flex-col items-start gap-2">{d.opening.questions.map((q) => <LinkButton key={q} href={askHref([d.id], q)} variant="secondary" size="sm" className="h-auto min-h-11 text-left whitespace-normal sm:min-h-9">{q}</LinkButton>)}<LinkButton href={askHref([d.id])}>Ask something else</LinkButton></div>;
}
