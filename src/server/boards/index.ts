import 'server-only';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { Board, BoardOperation, BoardOperationInput, ChangeBoard, createBoardSchema, ResolvedBoard } from '@/contracts';
import { applyOperations } from '@/lib/board/reduce';
import { autoTitle, newBoard } from '@/lib/board/rules';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { boardCompanies } from './companies';
import { quotesOfRun } from './quotes';
import { resolveBoard } from './resolve';
import { commitChange, deleteBoard, insertBoard, loadBoard, moveTo, requestDone, type BoardRecord } from './store';

export { boardPreviews, type BoardPreview } from './previews';
export { listBoards } from './store';
const missing = () => new AppError('NOT_FOUND', 'We could not find that board.');
const conflict = (version: number) => new AppError('CONFLICT', 'The board changed in the meantime. Load it again and repeat your change.', { version });

export async function getBoard(userId: string, id: string): Promise<ResolvedBoard> {
  const record = await loadBoard(userId, { id });
  if (!record) throw missing();
  return resolveBoard(record, userId);
}
/** Null when the conversation has no board yet. */
export async function getBoardOfConversation(userId: string, conversationId: string): Promise<ResolvedBoard | null> {
  const record = await loadBoard(userId, { conversationId });
  return record && resolveBoard(record, userId);
}

export async function createBoard(userId: string, input: z.infer<typeof createBoardSchema>): Promise<ResolvedBoard> {
  const companyIds = [...new Set(input.companyIds)];
  const companies = await boardCompanies(companyIds, userId);
  if (companies.size < companyIds.length) throw new AppError('INVALID_INPUT', 'One of the companies you picked is not in our list.');
  const board = newBoard(input.title ?? ((autoTitle(companyIds, companies) || 'New board')), companyIds);
  const writer = { userId, by: 'PERSON' as const };
  const conversationId = input.conversationId ?? randomUUID();
  if (!input.conversationId) await db.conversation.create({ data: { id: conversationId, userId, title: board.title, instrumentId: companyIds[0] ?? null } });
  try {
    const saved = await insertBoard(writer, conversationId, board);
    if (saved) return resolveBoard({ ...saved, conversationId, canUndo: false, canRedo: false, updatedAt: new Date(), board }, userId);
  } catch (e) {
    if (!input.conversationId) await db.conversation.deleteMany({ where: { id: conversationId, userId, messages: { none: {} } } });
    throw e;
  }
  const existing = await loadBoard(userId, { conversationId });
  if (existing) throw new AppError('CONFLICT', 'This conversation already has a board.', { boardId: existing.id });
  throw new AppError('NOT_FOUND', 'We could not find that conversation.');
}

/** Turns what a browser may send into what is stored. A person's note is theirs, unless they only moved or renamed one of ours. */
async function toStored(userId: string, operations: readonly BoardOperationInput[], board: Board): Promise<BoardOperation[]> {
  return Promise.all(operations.map(async (op): Promise<BoardOperation> => {
    if (op.op !== 'addBlock' && op.op !== 'updateBlock') return op;
    const { block } = op;
    if (block.type === 'note') {
      const was = op.op === 'updateBlock' ? board.blocks.find((b) => b.id === op.blockId) : undefined;
      const kept = was?.type === 'note' && was.text === block.text ? { by: was.by, citations: was.citations, ...(was.at ? { at: was.at } : {}) } : { by: 'PERSON' as const, citations: [], at: new Date().toISOString() };
      return { ...op, block: { ...block, ...kept } };
    }
    if (block.type === 'quotes' && 'runId' in block) {
      const { runId, citationIds, ...rest } = block;
      return { ...op, block: { ...rest, passages: await quotesOfRun(userId, runId, citationIds) } };
    }
    return { ...op, block } as BoardOperation;
  }));
}

export async function changeBoard(userId: string, id: string, { expectedVersion, idempotencyKey, operations }: ChangeBoard): Promise<ResolvedBoard> {
  const record = await loadBoard(userId, { id });
  if (!record) throw missing();
  const again = async () => {
    const [done, now] = await Promise.all([idempotencyKey ? requestDone(userId, id, idempotencyKey) : false, loadBoard(userId, { id })]);
    if (!now) throw missing();
    // The first reply was lost on the way: the change is there, so show it.
    if (done) return resolveBoard(now, userId);
    throw conflict(now.version);
  };
  if (record.version !== expectedVersion) return again();
  const [stored, companies] = await Promise.all([toStored(userId, operations, record.board), boardCompanies([...record.board.companyIds, ...operations.flatMap((op) => (op.op === 'setCompanies' ? op.companyIds : []))], userId)]);
  const result = applyOperations(record.board, stored, companies);
  if (!result.ok) throw new AppError('INVALID_INPUT', result.problems[0].message, { problems: result.problems });
  const version = await commitChange({ userId, by: 'PERSON', requestKey: idempotencyKey }, id, expectedVersion, result);
  if (version === null) return again();
  return resolveBoard({ ...record, version, canUndo: true, canRedo: false, updatedAt: new Date(), board: result.board }, userId);
}

export async function stepBoard(userId: string, id: string, direction: 'undo' | 'redo', expectedVersion: number): Promise<ResolvedBoard> {
  const moved = await moveTo(direction, { userId, by: 'PERSON' }, id, expectedVersion);
  const record = await loadBoard(userId, { id });
  if (!record) throw missing();
  if (moved === null) throw record.version === expectedVersion ? new AppError('CONFLICT', direction === 'undo' ? 'There is nothing to undo.' : 'There is nothing to redo.', { version: record.version }) : conflict(record.version);
  return resolveBoard(record, userId);
}

/** A new name does not clash with anything, so it is put on whatever version is there. */
export async function renameBoard(userId: string, id: string, title: string): Promise<ResolvedBoard> {
  let record: BoardRecord | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    record = await loadBoard(userId, { id });
    if (!record) throw missing();
    const change = { operations: [{ op: 'setTitle' as const, title }], board: { ...record.board, title } };
    const version = await commitChange({ userId, by: 'PERSON' }, id, record.version, change);
    if (version !== null) return resolveBoard({ ...record, version, canUndo: true, canRedo: false, updatedAt: new Date(), board: change.board }, userId);
  }
  throw conflict(record!.version);
}

export async function removeBoard(userId: string, id: string): Promise<void> {
  if (!(await deleteBoard(userId, id))) throw missing();
}
