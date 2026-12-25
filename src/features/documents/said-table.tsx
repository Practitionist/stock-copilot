import type { ReactNode } from 'react';
import { textLink } from '@/components/ui/styles';
import { RESULT_LABELS, SAID_REASONS, type SaidQuote, type SaidRow, type SaidView } from '@/contracts';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { pageHref } from './opening-view';

/** One sentence of a document, with who said it, when, and the page. */
function Words({ q, lead, children }: { q: SaidQuote; lead?: ReactNode; children?: ReactNode }) {
  return (
    <div className="[&+&]:mt-3">
      {lead ? <p className="tabular font-semibold">{lead}</p> : null}
      <q className="text-sm break-words">{q.quote}</q>
      <p className="mt-0.5 text-[13px] text-ink-faint">{[q.who, q.date ? formatDate(q.date) : q.title].filter(Boolean).join(', ')}, <a href={pageHref({ id: q.filingId, sourceUrl: q.sourceUrl }, q.page)} target="_blank" rel="noreferrer" className={textLink}>page {q.page}<span className="sr-only"> of {q.title}, in a new tab</span></a></p>
      {children}
    </div>
  );
}
const HEAD = ['What it is about', 'Said', 'Reported', 'Where it lies'];
const cell = 'block py-1 align-top md:table-cell md:py-4 md:pr-5';
/** The heading of a column, on a phone in front of its cell. */
const Label = ({ children }: { children: string }) => <span aria-hidden className="mb-1 block text-[13px] text-ink-faint md:hidden">{children}</span>;

function Row({ row: r }: { row: SaidRow }) {
  const changed = r.targets.length > 1;
  return (
    <tr role="row" className="block border-b border-rule py-3 md:table-row md:py-0">
      <th role="rowheader" scope="row" className={cn(cell, 'text-left font-semibold')}>{r.subject}{r.due ? <span className="block text-sm font-normal text-ink-soft">{r.kind === 'EVENT' ? 'by' : 'period to'} {formatDate(r.due)}</span> : null}</th>
      <td role="cell" className={cell}><Label>Said</Label>{r.targets.map((t, i) => <Words key={i} q={t} lead={<>{changed ? (i === 0 ? 'First: ' : 'Changed to: ') : null}{t.range}</>} />)}</td>
      <td role="cell" className={cell}>
        <Label>Reported</Label>
        {r.reported ? <Words q={r.reported} lead={r.reported.figure}>{r.reported.also ? <Words q={r.reported.also} /> : null}</Words> : null}
        {r.later.length ? <div className={cn(r.reported && 'mt-3 border-t border-rule pt-3')}>{r.reported ? <p className="text-[13px] text-ink-soft">What it said about that guidance</p> : null}{r.later.map((q, i) => <Words key={i} q={q} />)}</div> : null}
        {!r.reported && !r.later.length ? <p className="text-sm text-ink-soft">Nothing yet</p> : null}
      </td>
      <td role="cell" className={cell}>
        <Label>Where it lies</Label>
        {r.targets.map((t, i) => (t.result ? <p key={i} className="font-semibold">{changed ? <span className="font-normal text-ink-soft">{t.range}: </span> : null}{RESULT_LABELS[t.result]}</p> : null))}
        {r.reason ? <p className="text-sm text-ink-soft"><span className="font-semibold text-ink">No result. </span>{SAID_REASONS[r.reason]}</p> : null}
      </td>
    </tr>
  );
}

/** Said against reported, for all the person's documents of one company. */
export function SaidTable({ view }: { view: SaidView }) {
  return (
    <section id="said" aria-labelledby="said-title" className="mt-12 scroll-mt-20">
      <h2 id="said-title" className="text-xl">What {view.company} said, and what followed</h2>
      <p className="mt-1 mb-3 max-w-prose text-sm text-ink-soft">From your {view.documents.length} documents of this company. Both sides are its own words and figures. Fixed rules compare them, and only when both are for the same thing, period and basis. No AI takes part.</p>
      {view.rows.length ? (
        // The roles are written out because a table laid out as blocks, as on a phone, loses them.
        <table role="table" className="block w-full md:table md:table-fixed">
          <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group"><tr role="row" className="border-b border-rule-strong text-left text-sm">{HEAD.map((h, i) => <th key={h} role="columnheader" scope="col" className={cn('py-2 pr-5 font-semibold', i === 0 || i === 3 ? 'md:w-[19%]' : 'md:w-[31%]')}>{h}</th>)}</tr></thead>
          <tbody role="rowgroup" className="block md:table-row-group">{view.rows.map((r, i) => <Row key={i} row={r} />)}</tbody>
        </table>
      ) : <p className="border-y border-rule py-4 text-ink-soft">We found no range, dated plan or stated aim in the earlier documents that we can read by rules.</p>}
    </section>
  );
}
