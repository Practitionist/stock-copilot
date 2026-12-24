'use client';
import { Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { Button } from '@/components/ui/button';
import { DropdownMenu } from '@/components/ui/dropdown-menu';
import { iconButton } from '@/components/ui/styles';
import type { ResolvedBoard } from '@/contracts';
import { arrange, sharedNotes } from './layout';
import { BoardActions } from './board-actions';
import { BlockFrame, handleId } from './block-frame';
import { BoardHeader } from './board-header';
import { BoardSkeleton } from './board-skeleton';
import { starters, type Starter } from './starters';
import type { BoardControl } from './use-board';

/** Said in plain words, with a way on. It never covers the board. */
function Notice({ control }: { control: BoardControl }) {
  const { notice } = control;
  if (!notice) return null;
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-warn-wash py-2 pr-2 pl-4 text-sm">
      <p className="min-w-0 flex-1 basis-64">{notice.text}</p>
      {notice.again ? <Button size="sm" variant="secondary" onClick={control.retry}>{notice.again.label}</Button> : null}
      <button type="button" onClick={control.dismiss} aria-label="Dismiss" className={iconButton}><X aria-hidden className="size-4" /></button>
    </div>
  );
}

function StarterGrid({ items, onPick }: { items: readonly Starter[]; onPick: (s: Starter) => void }) {
  return (
    <ul className="mt-3 divide-y divide-rule border-y border-rule">
      {items.map((s) => (
        <li key={s.label}>
          <button type="button" onClick={() => onPick(s)} className="group flex min-h-11 w-full items-center gap-3 py-2 text-left">
            <Plus aria-hidden className="size-4 shrink-0 text-pen" /><span className="font-semibold text-pen group-hover:underline">{s.label}</span><span className="min-w-0 truncate text-sm text-ink-soft">{s.hint}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Blocks({ control, board }: { control: BoardControl; board: ResolvedBoard }) {
  const once = sharedNotes(board.blocks);
  const [drag, setDrag] = useState<{ id: string; over: number } | null>(null);
  const moved = useRef<string | null>(null);
  // Moving a block takes its handle out of the page for a moment, and the keyboard with it.
  useEffect(() => {
    const id = moved.current;
    if (id && document.activeElement?.id !== handleId(id)) document.getElementById(handleId(id))?.focus({ preventScroll: true });
    moved.current = null;
  }, [board.blocks]);
  const move = (blockId: string, position: number) => {
    moved.current = blockId;
    void control.change([{ op: 'moveBlock', blockId, position }]);
    requestAnimationFrame(() => document.getElementById(`block-${blockId}`)?.scrollIntoView({ block: 'nearest' }));
  };
  const drop = (position: number) => {
    if (drag && board.blocks[position]?.id !== drag.id) void control.change([{ op: 'moveBlock', blockId: drag.id, position }]);
    setDrag(null);
  };
  return (
    <>
    {once.length ? <ul className="mb-4 max-w-prose space-y-1 text-[13px] text-ink-soft">{once.map((n) => <li key={n}>{n}</li>)}</ul> : null}
    <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
      {arrange(board.blocks).map(({ block, wide }, index) => (
        <BlockFrame
          key={block.id} block={block} board={board} index={index} wide={wide} mark={control.marks[block.id]}
          without={once} onChange={control.change} onMove={move}
          drag={{ onStart: (id) => setDrag({ id, over: index }), onOver: (over) => setDrag((d) => (d && d.over !== over ? { ...d, over } : d)), onDrop: drop, onEnd: () => setDrag(null), lifted: drag?.id === block.id, target: drag !== null && drag.id !== block.id && drag.over === index }}
        />
      ))}
    </div>
    </>
  );
}

export interface BoardPaneProps {
  control: BoardControl;
  conversationId: string | null;
  /** Companies the conversation is about, for a board that is still empty. */
  companyIds: string[];
  /** The first question is being worked on. */
  working: boolean;
  /** Companies the last question named that we hold no accounts of, for when there is no board. */
  uncovered: readonly { id: string; name: string }[];
  corner?: ReactNode;
  /** How to add the reports of companies we hold no accounts of. */
  offer: (uncovered: readonly { id: string; name: string }[]) => ReactNode;
}
export function BoardPane({ control, conversationId, companyIds, working, uncovered, corner, offer }: BoardPaneProps) {
  const { board } = control;
  const empty = !board?.blocks.length;
  const lacking = board?.companies.filter((c) => !c.coverage).map((c) => ({ id: c.id, name: c.short })) ?? uncovered;
  // Nothing can be drawn yet, so the way to add the accounts is all there is to say.
  const waitsForReport = board !== null && lacking.length > 0 && lacking.length === board.companies.length;
  const more = board && !empty ? starters(board.board, board.companies) : [];
  return (
    <>
      {board ? <BoardHeader board={board} busy={control.busy} onChange={(ops) => void control.change(ops)} onStep={(d) => void control.step(d)} corner={corner} actions={empty ? null : <BoardActions boardId={board.id} version={board.version} />} />
        : <header className="flex min-h-14 items-center justify-between border-b border-rule bg-paper px-4 sm:px-6"><h2 className="text-lg">Board</h2>{corner}</header>}
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain bg-sunken short:overflow-visible" data-board-scroll>
        {empty && working ? <BoardSkeleton words="Your board fills up here as soon as the figures are read." /> : (
          <div className="@container p-4 sm:p-6">
            <Notice control={control} />
            {lacking.length ? <div className="mx-auto mb-4 empty:hidden">{offer(lacking)}</div> : null}
            {empty ? !waitsForReport && <EmptyBoard control={control} conversationId={conversationId} companyIds={companyIds} /> : (
              <>
                <Blocks control={control} board={board} />
                {more.length ? (
                  <div className="mt-4 flex justify-center">
                    <DropdownMenu align="start" triggerClassName="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-semibold text-pen hover:bg-pen-wash sm:min-h-9" trigger={<><Plus aria-hidden className="size-4" />Add a block</>}
                      items={more.map((s) => ({ label: <span>{s.label}<span className="ml-2 text-ink-faint">{s.hint}</span></span>, onSelect: () => void control.change(s.operations) }))} />
                  </div>
                ) : null}
                <p className="mt-6 text-center text-[13px] text-ink-faint">Research, not advice. Figures are read from their sources each time you open this board.</p>
              </>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function EmptyBoard({ control, conversationId, companyIds }: Pick<BoardPaneProps, 'control' | 'conversationId' | 'companyIds'>) {
  const { board } = control;
  const items = board ? starters(board.board, board.companies) : [];
  return (
    <div className="panel mx-auto max-w-xl p-5 sm:p-6">
      <h3 className="text-lg">Nothing on this board yet</h3>
      <p className="mt-1 text-ink-soft">Charts, tables and quotes appear here as you ask. Try &ldquo;compare Infosys and Wipro&rdquo;, or start one yourself.</p>
      {items.length ? <StarterGrid items={items} onPick={(s) => void control.change(s.operations)} /> : null}
      {!board && conversationId && companyIds.length ? <Button variant="secondary" className="mt-4" pending={control.busy} onClick={() => void control.create({ conversationId, companyIds, operations: [{ op: 'addBlock', block: { type: 'tiles', metricKeys: ['revenue', 'net_income', 'net_margin', 'roe'] } }] })}>Start with key figures</Button> : null}
      {!items.length && conversationId && !companyIds.length ? (
        <div className="mt-4"><p className="mb-1 font-semibold">Pick a company</p>
          <CompanySearch label="Company for this board" placeholder="Company name or symbol" onSelect={(c) => {
            const first = { op: 'addBlock' as const, block: { type: 'tiles' as const, metricKeys: ['revenue', 'net_income', 'net_margin', 'roe'] } };
            void (board ? control.change([{ op: 'setCompanies', companyIds: [c.id] }, first]) : control.create({ conversationId, companyIds: [c.id], operations: [first] }));
          }} />
        </div>
      ) : null}
    </div>
  );
}
