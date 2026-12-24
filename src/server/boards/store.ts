import 'server-only';
import { randomUUID } from 'node:crypto';
import { BOARD_LIMITS, boardOperationSchema, boardSchema, type Board, type BoardOperation, type BoardSummary } from '@/contracts';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';

/** A board as stored, before its blocks are filled. */
export interface BoardRecord { id: string; conversationId: string; version: number; canUndo: boolean; canRedo: boolean; updatedAt: Date; board: Board }
export type By = 'PERSON' | 'COPILOT';
/** Who asks for a change. With a run id nothing is written once that run was stopped, or its user erased the account. */
export interface Writer { userId: string; by: By; runId?: string | null; requestKey?: string | null }

const json = (v: unknown) => Prisma.sql`${JSON.stringify(v)}::jsonb`;
const OPEN_RUN = Prisma.sql`status IN ('QUEUED', 'RUNNING', 'VALIDATING')`;
/** Locks the run row, so a stop and a change cannot cross: whichever comes first decides. */
const runIsOpen = ({ userId, runId }: Writer) => (runId ? Prisma.sql`run AS MATERIALIZED (SELECT id FROM ai_runs WHERE id = ${runId} AND user_id = ${userId} AND ${OPEN_RUN} FOR UPDATE)` : Prisma.sql`run AS (SELECT 1 AS id)`);

type Which = { id: string } | { conversationId: string };
/** Null when there is none, or when it is someone else's. */
export async function loadBoard(userId: string, which: Which): Promise<BoardRecord | null> {
  const where = 'id' in which ? Prisma.sql`b.id = ${which.id}` : Prisma.sql`b.conversation_id = ${which.conversationId}`;
  const [row] = await db.$queryRaw<(Omit<BoardRecord, 'board'> & { state: unknown })[]>`
    SELECT b.id, b.conversation_id AS "conversationId", b.version, b.updated_at AS "updatedAt", v.state,
      EXISTS (SELECT 1 FROM board_versions p WHERE p.board_id = b.id AND p.version = v.parent) AS "canUndo",
      EXISTS (SELECT 1 FROM board_versions c WHERE c.board_id = b.id AND c.parent = b.version) AS "canRedo"
    FROM boards b JOIN board_versions v ON v.board_id = b.id AND v.version = b.version WHERE ${where} AND b.user_id = ${userId}`;
  if (!row) return null;
  const { state, ...record } = row;
  return { ...record, board: boardSchema.parse(state) };
}

export async function listBoards(userId: string, limit = 100): Promise<BoardSummary[]> {
  const rows = await db.$queryRaw<(Omit<BoardSummary, 'updatedAt'> & { updatedAt: Date })[]>`
    SELECT b.id, b.conversation_id AS "conversationId", b.title, b.version, b.updated_at AS "updatedAt", v.state->'companyIds' AS "companyIds", jsonb_array_length(v.state->'blocks')::int AS "blockCount"
    FROM boards b JOIN board_versions v ON v.board_id = b.id AND v.version = b.version WHERE b.user_id = ${userId} ORDER BY b.updated_at DESC, b.id LIMIT ${limit}`;
  return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
}

export interface Change { operations: readonly BoardOperation[]; board: Board }
/** Version 1 is the empty start, so the first real change can be undone too. Null when the conversation already has a board, is not theirs, or the run was stopped. */
export async function insertBoard(writer: Writer, conversationId: string, start: Board, change?: Change): Promise<{ id: string; version: number } | null> {
  const { userId, by, runId } = writer;
  const id = randomUUID();
  const version = change ? 2 : 1;
  const [row] = await db.$queryRaw<{ saved: number; held: number }[]>`
    WITH ${runIsOpen(writer)}, held AS (SELECT count(*)::int AS n FROM boards WHERE user_id = ${userId}),
    b AS (INSERT INTO boards (id, user_id, conversation_id, title, version, last_version)
      SELECT ${id}, ${userId}, c.id, ${(change?.board ?? start).title}, ${version}, ${version} FROM conversations c, run, held
      WHERE c.id = ${conversationId} AND c.user_id = ${userId} AND held.n < ${BOARD_LIMITS.perPerson} ON CONFLICT (conversation_id) DO NOTHING RETURNING id),
    v AS (INSERT INTO board_versions (board_id, version, parent, by, run_id, operations, state)
      SELECT b.id, n.version, n.parent, ${by}, ${runId ?? null}, n.operations, n.state
      FROM b, (VALUES (1, NULL::int, '[]'::jsonb, ${json(start)}) ${change ? Prisma.sql`, (2, 1, ${json(change.operations)}, ${json(change.board)})` : Prisma.empty}) AS n (version, parent, operations, state))
    SELECT (SELECT count(*)::int FROM b) AS saved, held.n AS held FROM held`;
  if (row.saved) return { id, version };
  if (row.held >= BOARD_LIMITS.perPerson) throw new AppError('PLAN_LIMIT', `You can keep up to ${BOARD_LIMITS.perPerson} boards. Delete one you no longer need.`);
  return null;
}

/** Saves a change made from version `from`. Null when the board has moved on since, is not theirs, or the run was stopped. */
export async function commitChange(writer: Writer, boardId: string, from: number, change: Change): Promise<number | null> {
  const { userId, by, runId, requestKey } = writer;
  const [row] = await db.$queryRaw<{ version: number }[]>`
    WITH ${runIsOpen(writer)},
    b AS (UPDATE boards SET version = last_version + 1, last_version = last_version + 1, title = ${change.board.title}, updated_at = now()
      WHERE id = ${boardId} AND user_id = ${userId} AND version = ${from} AND EXISTS (SELECT 1 FROM run) RETURNING id, version),
    v AS (INSERT INTO board_versions (board_id, version, parent, by, run_id, request_key, operations, state)
      SELECT b.id, b.version, ${from}, ${by}, ${runId ?? null}, ${requestKey ?? null}, ${json(change.operations)}, ${json(change.board)} FROM b),
    old AS (DELETE FROM board_versions USING b WHERE board_id = b.id AND board_versions.version <= b.version - ${BOARD_LIMITS.versions})
    SELECT version FROM b`;
  return row?.version ?? null;
}

/** Undo goes to the version this one was made from. Redo goes to the newest version made from this one. */
export async function moveTo(direction: 'undo' | 'redo', writer: Pick<Writer, 'userId' | 'by' | 'runId'>, boardId: string, from: number): Promise<number | null> {
  const target = direction === 'undo'
    ? Prisma.sql`SELECT p.version, p.state FROM board_versions v JOIN board_versions p ON p.board_id = v.board_id AND p.version = v.parent WHERE v.board_id = ${boardId} AND v.version = ${from}`
    : Prisma.sql`SELECT version, state FROM board_versions WHERE board_id = ${boardId} AND parent = ${from} ORDER BY version DESC LIMIT 1`;
  const [row] = await db.$queryRaw<{ version: number }[]>`
    WITH ${runIsOpen(writer)}, t AS (${target})
    UPDATE boards b SET version = t.version, title = t.state->>'title', updated_at = now() FROM t
    WHERE b.id = ${boardId} AND b.user_id = ${writer.userId} AND b.version = ${from} AND EXISTS (SELECT 1 FROM run) RETURNING b.version`;
  return row?.version ?? null;
}

export async function deleteBoard(userId: string, id: string): Promise<boolean> {
  return (await db.board.deleteMany({ where: { id, userId } })).count > 0;
}
export const requestDone = (userId: string, boardId: string, requestKey: string): Promise<boolean> =>
  db.boardVersion.count({ where: { boardId, requestKey, board: { userId } } }).then((n) => n > 0);

export interface RunChange { boardId: string; from: number; version: number; operations: BoardOperation[]; before: Board }
/** What one run changed, in order, for someone who reconnects to it. */
export async function changesOfRun(userId: string, runId: string): Promise<RunChange[]> {
  const rows = await db.$queryRaw<{ boardId: string; version: number; parent: number; operations: unknown; before: unknown }[]>`
    SELECT v.board_id AS "boardId", v.version, v.parent, v.operations, p.state AS before FROM board_versions v JOIN boards b ON b.id = v.board_id
    JOIN board_versions p ON p.board_id = v.board_id AND p.version = v.parent WHERE v.run_id = ${runId} AND b.user_id = ${userId} ORDER BY v.version`;
  return rows.map((r) => ({ boardId: r.boardId, from: r.parent, version: r.version, operations: boardOperationSchema.array().parse(r.operations), before: boardSchema.parse(r.before) }));
}
export const runChangedBoard = (runId: string, tx: Pick<typeof db, 'boardVersion'> = db): Promise<boolean> => tx.boardVersion.count({ where: { runId, parent: { not: null } } }).then((n) => n > 0);
