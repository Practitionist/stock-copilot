import { Fragment } from 'react';
import { CitationMark, SourceChip } from '@/components/data/citation-mark';
import { QuoteText } from '@/components/data/quote-text';
import type { NoteData, QuotesData } from '@/contracts';
import { readableText } from '@/lib/text';

/** Words from the filings, each with the way back to where it stands. */
export function QuotesBody({ quotes }: QuotesData) {
  return (
    <ul className="space-y-4">
      {quotes.map((q) => (
        <li key={q.id}>
          <blockquote className="border-l-2 border-rule-strong pl-3 leading-relaxed break-words"><QuoteText quote={q.quote} /></blockquote>
          <p className="mt-2"><SourceChip citations={q} /></p>
        </li>
      ))}
    </ul>
  );
}

/** A note by the copilot carries its sources. A person's own note is theirs, and says so. */
export function NoteBody({ note }: { note: NoteData }) {
  return (
    <>
      <div className="max-w-prose space-y-2 leading-relaxed break-words">{note.text.split(/\n+/).filter(Boolean).map((p, i) => <p key={i}>{readableText(p)}</p>)}</div>
      {note.by === 'PERSON' ? <p className="mt-3 text-[13px] text-ink-faint">Your own words. We have not checked them.</p>
        : note.citations.length ? <p className="mt-3 text-[13px] text-ink-faint">Sources {note.citations.map((c, i) => <Fragment key={c.id}><CitationMark citation={c} n={i + 1} /> </Fragment>)}</p> : null}
    </>
  );
}
