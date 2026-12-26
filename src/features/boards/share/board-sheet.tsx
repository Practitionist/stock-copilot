import type { ReactNode } from 'react';
import { externalUrl } from '@/components/data/safe-url';
import type { ResolvedBlock, SharedBoard } from '@/contracts';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { BlockBody } from '../block-body';
import { MOST_LINES, sharedNotes } from '../layout';
import { collectSources } from './sources';
import './print.css';

/** What a printed or shared board needs. A ResolvedBoard fits too. */
export type SheetBoard = Pick<SharedBoard, 'title' | 'companies' | 'board' | 'blocks'>;
export interface BoardSheetProps {
  board: SheetBoard;
  /** Said under the title, for example the date. */
  subtitle: ReactNode;
  /** Someone else's board: their assumptions, not the reader's. */
  shared?: boolean;
  /** Buttons beside the title. Not printed. */
  actions?: ReactNode;
}
export const NOT_ADVICE = 'For research and education only. This is not investment advice or a recommendation to buy, sell or hold.';

/** Tables that can be longer than a page. Everything else is kept whole. */
/** Rows of a table that surely fit on one page. */
const ONE_PAGE = 20;
const isLong = (b: ResolvedBlock) => b.type === 'screen' || b.type === 'quotes' || b.type === 'redFlags' || b.type === 'tiles' || (b.type === 'compare' && b.data?.over === 'span' && b.data.series.length > ONE_PAGE);
/** One small chart for each company. Together they are taller than a page, so it may turn between two of them. */
const isPanels = (b: ResolvedBlock) => b.type === 'chart' && b.data != null && b.data.kind !== 'rank' && !b.data.focus && b.data.series.length > MOST_LINES;

/** A board to read and not to change: for a shared link, and for paper. Sources are numbered and listed at the end. */
export function BoardSheet({ board, subtitle, shared, actions }: BoardSheetProps) {
  const once = sharedNotes(board.blocks);
  const sources = collectSources(board.blocks, new Map(board.companies.map((c) => [c.id, c.short])));
  return (
    <article className="board-sheet" data-wide>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-rule pb-4">
        <div className="min-w-0"><h1 className="text-3xl break-words">{board.title}</h1><p className="mt-1 text-ink-soft">{subtitle}</p></div>
        {actions ? <div className="sheet-screen flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      <p className="mt-3 text-sm text-ink-soft">{NOT_ADVICE}</p>
      {once.length ? <ul className="mt-1 space-y-1 text-sm text-ink-soft">{once.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      {board.blocks.map((b) => {
        const numbers = sources.of.get(b.id) ?? [];
        // A scenario says its own notes, next to its assumptions.
        const notes = b.type === 'scenario' ? [] : b.notes.filter((n) => !once.includes(n));
        return (
          <div key={b.id} role="group" aria-labelledby={`${b.id}-title`} className={cn('sheet-block panel @container mt-4 p-4 sm:p-5', isLong(b) && 'sheet-long', isPanels(b) && 'sheet-panels')}>
            <h2 id={`${b.id}-title`} className="mb-3 text-lg">{b.heading}</h2>
            {b.type === 'price' ? <><div className="sheet-screen"><BlockBody block={b} board={board} without="all" /></div><p className="hidden text-ink-soft print:block">The price chart comes from TradingView and is only shown on screen.</p></> : <BlockBody block={b} board={board} without="all" shared={shared} headingLevel={2} />}
            {b.type === 'note' && b.data?.by === 'COPILOT' ? <p className="mt-2 text-[13px] text-ink-faint">Written by AI{b.data.at ? ` on ${formatDate(b.data.at)}` : ''}. Its numbers were checked against the sources by code.</p> : null}
            {notes.length ? <ul className="mt-3 max-w-prose space-y-1 text-sm text-ink-soft">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
            {numbers.length ? <p className="mt-3 text-[13px] text-ink-faint">{numbers.length === 1 ? 'Source' : 'Sources'}: {numbers.join(', ')}</p> : null}
          </div>
        );
      })}
      {sources.list.length ? (
        <section aria-label="Sources" className="sheet-sources mt-8 border-t border-rule pt-4">
          <h2 className="mb-3 text-lg">Sources</h2>
          <ol className="space-y-1 text-sm">
            {sources.list.map((s) => { const url = externalUrl(s.url); return <li key={s.n} className="flex gap-2"><span className="tabular w-6 shrink-0 text-right text-ink-faint">{s.n}.</span><span className="min-w-0 break-words">{url ? <a href={url} target="_blank" rel="noreferrer" className="text-pen underline underline-offset-4">{s.title}</a> : s.title}{s.detail ? <span className="text-ink-soft">, {s.detail}</span> : null}</span></li>; })}
          </ol>
        </section>
      ) : null}
    </article>
  );
}
