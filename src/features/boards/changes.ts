import type { BoardCompany, BoardOperationInput, ResolvedBlock, ResolvedBoard } from '../../contracts/board.ts';
import { blockText } from '../../lib/board/describe.ts';

/** `first` is a block of a board that was empty: it comes in, but with everything new there is nothing to point out. */
export type Mark = 'first' | 'new' | 'changed';
const what = (b: ResolvedBlock) => JSON.stringify([b.request, b.companyIds, b.reason]);

/** Which blocks to point out after the board was loaded again. Moving a block, or a longer span, is not a change to it. */
export function marksBetween(before: ResolvedBoard | null, after: ResolvedBoard): Record<string, Mark> {
  const was = new Map(before?.blocks.map((b) => [b.id, what(b)]));
  return Object.fromEntries(after.blocks.flatMap((b): [string, Mark][] => (!was.has(b.id) ? [[b.id, was.size ? 'new' : 'first']] : was.get(b.id) !== what(b) ? [[b.id, 'changed']] : [])));
}

/**
 * The part of a change that needs no new figures, shown while the server saves it. What does need figures stays as it
 * is until the reply. The server's board always replaces this one.
 */
export function preview(board: ResolvedBoard, operations: readonly BoardOperationInput[]): ResolvedBoard {
  return operations.reduce((b, op): ResolvedBoard => {
    switch (op.op) {
      case 'setTitle': return { ...b, title: op.title };
      case 'setSpan': return { ...b, board: { ...b.board, span: op.span } };
      case 'removeBlock': return { ...b, blocks: b.blocks.filter((x) => x.id !== op.blockId) };
      case 'moveBlock': {
        const from = b.blocks.findIndex((x) => x.id === op.blockId);
        return from < 0 ? b : { ...b, blocks: b.blocks.toSpliced(from, 1).toSpliced(Math.min(op.position, b.blocks.length - 1), 0, b.blocks[from]) };
      }
      default: return b;
    }
  }, board);
}

/**
 * The block a line such as "Added a chart of net margin" is about, if it is still there. The line is kept with the
 * answer as words, so the words find the block. Null for a change to the whole board.
 */
export function blockOfChange(change: string, board: Pick<ResolvedBoard, 'blocks' | 'companies'>): string | null {
  const companies: ReadonlyMap<string, BoardCompany> = new Map(board.companies.map((c) => [c.id, c]));
  // The newest of two that read the same is the one a line was most likely about.
  return board.blocks.findLast((b) => change.endsWith(` ${blockText(b.request, companies)}`))?.id ?? null;
}
