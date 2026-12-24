'use client';
import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import { colorVar, type ChartColor } from '@/components/charts/types';
import type { ResolvedBlock, ResolvedBoard } from '@/contracts';
import { BlockBody } from '@/features/boards/block-body';
import { cn } from '@/lib/utils';

const Scenario = dynamic(() => import('@/features/boards/scenario/scenario-block').then((m) => m.ScenarioBlock));

/** What the product draws inside a block, to look at and not to change. */
export const BlockContent = ({ block, board }: { block: ResolvedBlock; board: ResolvedBoard }): ReactNode => (block.type === 'scenario' ? <Scenario block={block} hideHeading headingLevel={3} /> : <BlockBody block={block} board={board} />);

/** A block in the soft panel of a board, without the handles that only make sense on a board of your own. */
export function Panel({ block, board, className, children }: { block: ResolvedBlock; board: ResolvedBoard; className?: string; children?: ReactNode }) {
  return (
    <section aria-label={block.heading} className={cn('panel flex min-w-0 flex-col px-4 pt-4 pb-3 sm:px-5 [&_figure.panel]:border-0 [&_figure.panel]:p-0', className)}>
      <h3 className="mb-3 text-[1.0625rem] leading-snug text-pretty break-words">{block.heading}</h3>
      <div className="flex min-w-0 flex-1 flex-col">{children ?? <BlockContent block={block} board={board} />}</div>
    </section>
  );
}

/** The companies of a board with the colour each has in its charts. */
export function Companies({ board }: { board: ResolvedBoard }) {
  const several = board.companies.length > 1;
  return (
    <ul aria-label="Companies on this board" className="flex flex-wrap gap-2">
      {board.companies.map((c, i) => (
        <li key={c.id} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-rule bg-surface px-2.5 text-sm">
          {several ? <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: colorVar(((i % 7) + 1) as ChartColor) }} /> : null}{c.short}
        </li>
      ))}
    </ul>
  );
}
