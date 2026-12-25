import 'server-only';
import type { ResolvedBoard } from '@/contracts';
import { BoardDesk, type BoardPort, type OpenBoard } from '@/server/ai/board/desk';
import { layOut, runCommand } from '@/server/ai/board/without-ai';
import { companiesInQuestion } from '@/server/ai/evidence/facts-only';
import { EvidenceLedger } from '@/server/ai/evidence/ledger';
import { boardCompanies, measuresWithFigures } from '@/server/boards/companies';
import { resolveBoard } from '@/server/boards/resolve';
import { marketService } from '@/server/market';
import { plainMarket } from '@/server/market/kept';

/** Nobody is signed in, so only what everyone may see is read. */
const STRANGER = null;

/** Keeps the board in memory. Everything else is the way a signed-in person's board is made. */
const inMemory = (start: OpenBoard | null): BoardPort => {
  let open = start;
  return {
    load: async () => open,
    save: async (from, _start, { board }) => { open = { id: 'example', version: (from?.version ?? 0) + 1, board }; return open; },
    step: async () => null,
    companies: (ids) => boardCompanies(ids, STRANGER),
    held: (ids) => measuresWithFigures(ids, STRANGER),
    locate: async (refs) => refs.map(() => null),
  };
};

export interface BoardAnswer { question: string; /** The lines the copilot shows for what it did to the board. */ changes: string[]; /** What it adds in words of its own rules, such as "Your assumptions, not a forecast." */ notes: string[]; board: ResolvedBoard }

/**
 * What the copilot does to a board for this question, by the rules that need no AI model. The front page shows the
 * result as it is, so nothing on it is written by hand. Null when the question made no board.
 */
export async function answerOnBoard(question: string, on: OpenBoard | null = null): Promise<{ answer: BoardAnswer; open: OpenBoard } | null> {
  const port = inMemory(on);
  const desk = await BoardDesk.open(port, '', () => undefined);
  const reply = await runCommand(question, desk, { market: marketService });
  if (!reply) await layOut({ question, companies: await companiesInQuestion(question, marketService), citations: [], evidence: new EvidenceLedger().toAudit() }, desk);
  const open = await port.load();
  if (!desk.change || !open?.board.blocks.length) return null;
  const board = await resolveBoard({ ...open, conversationId: 'example', canUndo: false, canRedo: false, updatedAt: new Date() }, STRANGER, plainMarket);
  return { answer: { question, changes: desk.change.changes.filter((c) => !c.startsWith('Named the board')), notes: reply?.answer.gaps ?? [], board }, open };
}
