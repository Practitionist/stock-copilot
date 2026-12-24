import type { MessageContent } from '../../../contracts/copilot.ts';
import type { InstrumentRef } from '../../../contracts/company.ts';
import type { Citation } from '../../../contracts/common.ts';
import type { AuditEvidence } from '../evidence/ledger.ts';
import { companiesInQuestion } from '../evidence/facts-only.ts';
import { GRAMMAR } from '../evidence/topics.ts';
import type { AiDeps } from '../types.ts';
import { readCommand } from './commands.ts';
import { composeBoard } from './compose.ts';
import type { BoardDesk } from './desk.ts';

type AnswerMessage = Extract<MessageContent, { type: 'answer' }>;
const words = (s: string) => s.toLowerCase().replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** The one company a short phrase names, when nothing else is in the phrase: "Wipro's margins" is not a company. */
async function companyCalled(text: string, market: AiDeps['market']): Promise<InstrumentRef | null> {
  const typed = words(text).filter((w) => !GRAMMAR.has(w));
  if (!typed.length || typed.length > 5) return null;
  const found = await companiesInQuestion(text, market);
  if (found.length !== 1) return null;
  const own = new Set(words(`${found[0].name} ${found[0].symbol}`));
  // A single word can be a nickname that is not part of the name.
  return typed.length === 1 || typed.every((w) => own.has(w)) ? found[0] : null;
}

const reply = (headline: string, more: readonly string[] = []): AnswerMessage => ({
  type: 'answer', outcome: 'BOARD_EDIT', charged: false, modelLabel: null, disclosure: '', citations: [], answer: { headline, headlineCitationIds: [], sections: [], gaps: [...more], followUps: [] },
});

/** Carries out a plain order about the board. Null when the text is anything else. No model is asked and nothing is charged. */
export async function runCommand(text: string, desk: BoardDesk, deps: Pick<AiDeps, 'market'>): Promise<AnswerMessage | null> {
  if (!desk.board) return null;
  const command = await readCommand(text, { board: desk.board, known: desk.companies, findCompany: (t) => companyCalled(t, deps.market), learn: (ids) => desk.learn(ids) });
  if (!command) return null;
  if (command.kind === 'refused') return reply(command.message);
  if (command.kind !== 'change') {
    const moved = await desk.step(command.kind);
    const said = command.kind === 'undo' ? ['The last change to the board was undone.', 'There is nothing to undo.'] : ['The change to the board was made again.', 'There is nothing to redo.'];
    return { ...reply(said[moved ? 0 : 1]), ...(desk.change ? { board: desk.change } : {}) };
  }
  const result = await desk.apply(command.operations);
  if (!result.ok) return reply('The board was not changed.', result.problems);
  return { ...reply(`${result.changes.join('. ')}.`, result.notes), ...(desk.change ? { board: desk.change } : {}) };
}

/** Puts a sensible board beside an answer that no model wrote. The same words that chose the figures choose the blocks. */
export async function layOut(input: { question: string; companies: readonly InstrumentRef[]; citations: readonly Citation[]; evidence: AuditEvidence }, desk: BoardDesk): Promise<void> {
  const ids = [...new Set([...input.companies.map((c) => c.id), ...(desk.board?.companyIds ?? [])])];
  const chunkOf = new Map(input.evidence.passages.map((p) => [p.id, p.chunkId]));
  const refs = input.citations.flatMap((c) => { const chunkId = c.type === 'passage' ? chunkOf.get(c.id) : undefined; return c.type === 'passage' && chunkId ? [{ chunkId, quote: c.quote }] : []; });
  const [held, passages] = await Promise.all([desk.port.held(ids), refs.length ? desk.port.locate(refs) : [], desk.learn(ids)]);
  const operations = composeBoard({ question: input.question, companies: input.companies.flatMap((c) => desk.companies.get(c.id) ?? []), board: desk.board, known: desk.companies, held, passages: passages.flatMap((p) => p ?? []) });
  if (operations.length) await desk.apply(operations);
}
