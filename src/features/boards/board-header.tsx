'use client';
import { focusNext } from '@/components/ui/focus-next';
import { ChevronDown, Pencil, Plus, Redo2, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { colorVar, type ChartColor } from '@/components/charts/types';
import { CompanySearch } from '@/components/shell/company-search';
import { iconButton } from '@/components/ui/styles';
import { BOARD_LIMITS, type BoardOperationInput, type BoardSpan, type ResolvedBoard } from '@/contracts';
import { spanText } from '@/lib/board/describe';
import { cn } from '@/lib/utils';

const SPANS: BoardSpan[] = [...[3, 5, 8, 10, 15, 20].map((count) => ({ periodType: 'ANNUAL' as const, count })), ...[4, 8, 12, 20].map((count) => ({ periodType: 'QUARTER' as const, count }))];
const spanKey = (s: BoardSpan) => `${s.periodType}-${s.count}`;
const start = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The name of the board, changed where it stands. Enter or leaving the box saves, Escape puts it back. */
function Title({ title, onRename }: { title: string; onRename: (title: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = (save: boolean) => {
    const next = draft?.trim();
    setDraft(null);
    if (save && next && next !== title) onRename(next);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.key !== 'Enter' && e.key !== 'Escape') || e.nativeEvent.isComposing) return;
    e.preventDefault();
    close(e.key === 'Enter');
    requestAnimationFrame(() => button.current?.focus());
  };
  if (draft !== null) {
    return <input autoFocus aria-label="Name of the board" value={draft} maxLength={BOARD_LIMITS.title} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={() => close(true)} onKeyDown={onKeyDown} className="h-9 w-full min-w-0 flex-1 rounded-md border border-rule-strong bg-surface px-2 font-display text-lg font-semibold tracking-tight" />;
  }
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <h2 className="min-w-0 truncate text-lg" title={title}>{title}</h2>
      <button ref={button} type="button" onClick={() => setDraft(title)} aria-label="Rename the board" title="Rename" className={iconButton}><Pencil aria-hidden className="size-4" /></button>
    </div>
  );
}

function AddCompany({ onAdd }: { onAdd: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) box.current?.querySelector('input')?.focus(); }, [open]);
  if (!open) return <button ref={button} data-add-company type="button" onClick={() => setOpen(true)} className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md border border-dashed border-rule-strong px-2.5 text-sm hover:bg-sunken sm:min-h-8"><Plus aria-hidden className="size-4" />Add company</button>;
  const close = () => { setOpen(false); requestAnimationFrame(() => button.current?.focus()); };
  return (
    <div ref={box} className="flex w-full items-center sm:w-64" onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
      <CompanySearch className="flex-1" label="Company to add" placeholder="Company name or symbol" onSelect={(c) => { onAdd(c.id); close(); }} />
      <button type="button" onClick={close} aria-label="Do not add a company" className={iconButton}><X aria-hidden className="size-4" /></button>
    </div>
  );
}

export interface BoardHeaderProps {
  board: ResolvedBoard; busy: boolean;
  onChange: (operations: BoardOperationInput[]) => void;
  onStep: (direction: 'undo' | 'redo') => void;
  /** More buttons for this board, such as Share. They sit after undo and redo. */
  actions?: ReactNode;
  /** The button that hides this side of the window. */
  corner?: ReactNode;
}
export function BoardHeader({ board, busy, onChange, onStep, actions, corner }: BoardHeaderProps) {
  const ids = board.board.companyIds;
  const { span } = board.board;
  const spans = SPANS.some((s) => spanKey(s) === spanKey(span)) ? SPANS : [span, ...SPANS];
  // The colour of a company in charts of several. With one company, colour stands for the measure instead.
  const coloured = ids.length > 1;
  return (
    <header className="border-b border-rule bg-paper px-4 py-2 sm:px-6">
      <div className="flex min-h-11 items-center gap-1 sm:min-h-9">
        <Title title={board.title} onRename={(title) => onChange([{ op: 'setTitle', title }])} />
        {busy ? <span role="status" className="mr-1 text-[13px] text-ink-faint">Saving</span> : null}
        <button type="button" onClick={() => onStep('undo')} disabled={!board.canUndo} aria-label="Undo the last change" title="Undo" className={cn(iconButton, 'disabled:opacity-40')}><Undo2 aria-hidden className="size-4.5" /></button>
        <button type="button" onClick={() => onStep('redo')} disabled={!board.canRedo} aria-label="Redo" title="Redo" className={cn(iconButton, 'disabled:opacity-40')}><Redo2 aria-hidden className="size-4.5" /></button>
        {actions}
        {corner}
      </div>
      <div className="mt-1 flex items-center gap-2 pb-1 sm:flex-wrap">
        {/* One row that scrolls sideways on a phone, so the board itself starts high on the screen. */}
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto sm:contents">
        <ul aria-label="Companies on this board" className="contents">
          {board.companies.map((c) => (
            <li key={c.id} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md border border-rule pl-2.5 text-sm sm:min-h-8">
              {coloured ? <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: colorVar(((ids.indexOf(c.id) % 7) + 1) as ChartColor) }} /> : null}{c.short}
              <button type="button" onClick={(e) => { const header = e.currentTarget.closest('header'); focusNext(() => header?.querySelector('[data-add-company]')); onChange([{ op: 'setCompanies', companyIds: ids.filter((id) => id !== c.id) }]); }} aria-label={`Take ${c.short} off the board`} className="inline-flex size-11 items-center justify-center rounded-md text-ink-faint hover:bg-sunken hover:text-ink sm:size-8"><X aria-hidden className="size-3.5" /></button>
            </li>
          ))}
        </ul>
        {ids.length < BOARD_LIMITS.companies ? <AddCompany onAdd={(id) => { if (!ids.includes(id)) onChange([{ op: 'setCompanies', companyIds: [...ids, id] }]); }} /> : null}
        </div>
        <span className="relative ml-auto shrink-0">
          <label htmlFor="board-span" className="sr-only">Time shown</label>
          <select id="board-span" value={spanKey(span)} onChange={(e) => { const next = spans.find((s) => spanKey(s) === e.target.value); if (next) onChange([{ op: 'setSpan', span: next }]); }} className="min-h-11 cursor-pointer appearance-none rounded-md border border-rule bg-surface pr-8 pl-3 text-sm hover:bg-sunken sm:min-h-8">
            {spans.map((s) => <option key={spanKey(s)} value={spanKey(s)}>{start(spanText(s).replace(/^the /, ''))}</option>)}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-ink-soft" />
        </span>
      </div>
    </header>
  );
}
