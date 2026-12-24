import type { Board, BoardCompany, BoardOperation } from '../../../contracts/board.ts';
import { locate } from '../evidence/sentences.ts';
import type { BoardPort, OpenBoard } from '../board/desk.ts';
import { INSTRUMENTS, PASSAGES } from './fixtures.ts';

/** The fixture companies as a board sees them. The US one reports in dollars, the others in rupees. */
export const BOARD_COMPANIES = new Map(INSTRUMENTS.map((i): [string, BoardCompany] => [i.id, { ...i, short: i.name.replace(/ (?:Industries|Inc)$/, ''), accountsCurrency: i.coverage ? i.currency : null }]));

/** Storage in memory with the same rules: a change must start from the newest version, and undo follows the parent. */
export function memoryBoard(start: Board | null = null, held: Record<string, string[]> = {}) {
  const versions: { parent: number | null; board: Board; operations: BoardOperation[] }[] = start ? [{ parent: null, board: start, operations: [] }] : [];
  let at = versions.length;
  let refuse: (() => void) | null = null;
  const open = (): OpenBoard | null => (at ? { id: 'board-1', version: at, board: versions[at - 1].board } : null);
  const port: BoardPort = {
    load: async () => open(),
    async save(from, empty, change) {
      if (refuse) { const run = refuse; refuse = null; run(); return null; }
      if ((from?.version ?? 0) !== at) return null;
      if (!from) versions.push({ parent: null, board: empty, operations: [] });
      versions.push({ parent: from?.version ?? 1, ...change });
      at = versions.length;
      return { id: 'board-1', version: at };
    },
    async step(direction, from) {
      const to = direction === 'undo' ? versions[from.version - 1].parent : versions.findLastIndex((v) => v.parent === from.version) + 1 || null;
      if (to) at = to;
      return to;
    },
    companies: async (ids) => new Map(ids.flatMap((id) => { const c = BOARD_COMPANIES.get(id); return c ? [[id, c] as const] : []; })),
    held: async (ids) => new Map(ids.map((id) => [id, new Set(held[id])])),
    locate: async (refs) => refs.map(({ chunkId, quote }) => { const text = PASSAGES.find((p) => p.chunkId === chunkId.split('#')[0])?.text; const found = text && locate(text, quote); return text && found ? { chunkId, ...found, of: text.length } : null; }),
  };
  return {
    port, versions, open,
    /** Someone else changes the board just before the next save. */
    interfere(board: Board) { refuse = () => { versions.push({ parent: at, board, operations: [] }); at = versions.length; }; },
    /** The run is stopped just before the next save. */
    stop() { refuse = () => undefined; },
  };
}
