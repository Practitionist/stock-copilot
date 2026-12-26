'use client';
import { Ellipsis, GripVertical } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState, type DragEvent, type KeyboardEvent } from 'react';
import { DropdownMenu, type MenuEntry } from '@/components/ui/dropdown-menu';
import { iconButton } from '@/components/ui/styles';
import type { BoardOperationInput, ResolvedBlock, ResolvedBoard } from '@/contracts';
import { applyOperations, contentOf } from '@/lib/board/reduce';
import { cn } from '@/lib/utils';
import { BlockBody } from './block-body';
import type { Mark } from './changes';

const MeasuresDialog = dynamic(() => import('./measures-dialog').then((m) => m.MeasuresDialog));

export const blockAnchor = (id: string) => `block-${id}`;
export const handleId = (id: string) => `move-${id}`;

export interface BlockFrameProps {
  block: ResolvedBlock; board: ResolvedBoard; index: number; wide: boolean; mark?: Mark;
  onChange: (operations: BoardOperationInput[]) => Promise<boolean>;
  /** Notes said once for the whole board. */
  without: readonly string[];
  onMove: (blockId: string, to: number) => void;
  /** The block being dragged over the board, and where it would land. */
  drag: { onStart: (id: string) => void; onOver: (index: number) => void; onDrop: (index: number) => void; onEnd: () => void; lifted: boolean; target: boolean };
}

/** The other ways to show the same thing that the board would accept. */
function shapes(block: ResolvedBlock, board: ResolvedBoard): { label: string; operation: BoardOperationInput }[] {
  const content = contentOf(block.request);
  if (content.type !== 'chart' && content.type !== 'compare') return [];
  const { metricKeys, companyIds } = content;
  const focus = content.type === 'chart' ? content.focus : undefined;
  const base = { metricKeys, ...(companyIds ? { companyIds } : {}), ...(content.title ? { title: content.title } : {}) };
  const known = new Map(board.companies.map((c) => [c.id, c]));
  const all = [
    { label: 'Show the companies in order', on: content.type === 'chart' && content.kind === 'rank' && content.since === undefined && content.until === undefined, block: { type: 'chart' as const, kind: 'rank' as const, ...base, ...(focus ? { focus } : {}) } },
    { label: 'Show as lines', on: content.type === 'chart' && content.kind === 'line', block: { type: 'chart' as const, kind: 'line' as const, ...base, ...(focus ? { focus } : {}) } },
    { label: 'Show as bars', on: content.type === 'chart' && content.kind === 'bars', block: { type: 'chart' as const, kind: 'bars' as const, ...base, ...(focus ? { focus } : {}) } },
    { label: 'Show the latest year side by side', on: content.type === 'compare' && content.over === 'latest', block: { type: 'compare' as const, over: 'latest' as const, ...base } },
    { label: 'Show every period in a table', on: content.type === 'compare' && content.over === 'span', block: { type: 'compare' as const, over: 'span' as const, ...base } },
  ];
  return all.flatMap((s) => {
    const operation = { op: 'updateBlock' as const, blockId: block.id, block: s.block };
    return !s.on && applyOperations(board.board, [operation], known).ok ? [{ label: s.label, operation }] : [];
  });
}

export function BlockFrame({ block, board, index, wide, mark, without, onChange, onMove, drag }: BlockFrameProps) {
  const [choosing, setChoosing] = useState(false);
  const last = board.blocks.length - 1;
  const items: MenuEntry[] = [
    ...('metricKeys' in block.request ? [{ label: 'Change measures', onSelect: () => setChoosing(true) }] : []),
    ...shapes(block, board).map((s) => ({ label: s.label, onSelect: () => void onChange([s.operation]) })),
    { type: 'separator' },
    { label: 'Move up', disabled: index === 0, onSelect: () => onMove(block.id, index - 1) },
    { label: 'Move down', disabled: index === last, onSelect: () => onMove(block.id, index + 1) },
    { type: 'separator' },
    { label: 'Remove', danger: true, onSelect: () => void onChange([{ op: 'removeBlock', blockId: block.id }]) },
  ];
  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowUp: index - 1, ArrowLeft: index - 1, ArrowDown: index + 1, ArrowRight: index + 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (to >= 0 && to <= last && to !== index) onMove(block.id, to);
  };
  const start = (e: DragEvent<HTMLDivElement>) => {
    const panel = e.currentTarget.closest('[data-block]');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', block.heading);
    if (panel) e.dataTransfer.setDragImage(panel, 20, 20);
    drag.onStart(block.id);
  };
  return (
    <div
      role="group" id={blockAnchor(block.id)} tabIndex={-1} aria-labelledby={`${blockAnchor(block.id)}-title`} data-block={block.type}
      onDragOver={(e) => { e.preventDefault(); drag.onOver(index); }} onDrop={(e) => { e.preventDefault(); drag.onDrop(index); }}
      className={cn('panel group/block relative flex min-w-0 flex-col scroll-mt-4 px-4 pt-3 pb-4 outline-offset-2 sm:px-5', wide && '@3xl:col-span-2', mark === 'first' && 'mark-first', mark === 'new' && 'mark-new', mark === 'changed' && 'mark-changed', drag.lifted && 'opacity-40', drag.target && 'outline-2 outline-pen')}
    >
      <header className="mb-3 flex items-start gap-1">
        {/* Not a <button>: Firefox does not let one be dragged. */}
        <div
          role="button" tabIndex={0} id={handleId(block.id)} draggable onDragStart={start} onDragEnd={drag.onEnd} onKeyDown={onKeyDown}
          aria-label={`Move ${block.heading}. Place ${index + 1} of ${last + 1}. Use the arrow keys, or drag it`} title="Drag, or use the arrow keys"
          className="-ml-3 hidden h-9 w-6 shrink-0 cursor-grab items-center justify-center rounded-md text-ink-faint hover:bg-sunken hover:text-ink active:cursor-grabbing sm:inline-flex"
        ><GripVertical aria-hidden className="size-4" /></div>
        <h3 id={`${blockAnchor(block.id)}-title`} className="min-w-0 flex-1 py-1.5 text-[1.0625rem] leading-snug text-pretty break-words">{block.heading}{mark && mark !== 'first' ? <span className="ml-2 inline-block rounded-sm bg-pen-wash px-1.5 align-[0.1em] font-sans text-[13px] leading-5 font-semibold tracking-normal text-pen">{mark === 'new' ? 'New' : 'Changed'}</span> : null}</h3>
        <DropdownMenu triggerClassName={cn(iconButton, '-mr-2')} triggerLabel={`Options for ${block.heading}`} trigger={<Ellipsis aria-hidden className="size-4.5" />} items={items} />
      </header>
      {/* Beside a taller neighbour, the source line keeps to the bottom edge. */}
      <div className="flex min-w-0 flex-1 flex-col [&>div:last-child:has([aria-label='Show_as'])]:mt-auto"><BlockBody block={block} board={board} without={without} onScenario={(request) => onChange([{ op: 'updateBlock', blockId: block.id, block: request }])} /></div>
      {choosing ? <MeasuresDialog block={block} board={board} onClose={() => setChoosing(false)} onSave={(op) => void onChange([op])} /> : null}
    </div>
  );
}
