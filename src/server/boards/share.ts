import 'server-only';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { boardSchema, copySharedSchema, type Board, type BoardBlock, type BoardCompany, type FigureRef, type LeftOutBlock, type ResolvedBlock, type ShareBoard, type SharedBoard, type ShareView } from '@/contracts';
import { headingOf } from '@/lib/board/describe';
import { contentOf } from '@/lib/board/reduce';
import { autoTitle, newBoard } from '@/lib/board/rules';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { getHistory } from '@/server/market/metrics';
import { ownFigures } from '@/server/reports/private-figures';
import { boardCompanies } from './companies';
import { resolveBoard } from './resolve';
import { insertBoard, loadBoard, type BoardRecord } from './store';

/**
 * A read-only link. What leaves the account is a copy of the board's requests, made when the owner shares it, without
 * anything private. It is filled with figures as a stranger would see them (no viewer), so even a mistake in the copy
 * cannot show an upload. The address holds 256 random bits; only its fingerprint is stored.
 */
const DAY = 86_400_000;
const fingerprint = (token: string) => createHash('sha256').update(token).digest('hex');
const isToken = (token: string) => copySharedSchema.shape.token.safeParse(token).success;
const missing = () => new AppError('NOT_FOUND', 'We could not find that board.');

/** Words the copilot uses for what a person owns or saved. */
const ABOUT_THEM = /\b(?:your|my)\s+(?:\w+\s+)?(?:holdings?|portfolio|positions?|shares|watchlists?|thes[ie]s|reasons|uploads?|documents?|notes?)\b/i;
/** Figures and words from a person's own documents carry this licence wherever they appear. */
const holdsPrivate = (data: unknown): boolean => /"licence":"USER"/.test(JSON.stringify(data) ?? '');

/** Why a block stays private, or null when it may be shown to anyone. When in doubt it stays private. */
async function privateBlocks(board: Board): Promise<Map<string, string>> {
  const chunkIds = board.blocks.flatMap((b) => (b.type === 'quotes' ? b.passages.map((p) => p.chunkId) : []));
  const filingIds = board.blocks.flatMap((b) => (b.type === 'note' ? b.citations.flatMap((c) => (c.type === 'passage' ? [c.filingId] : [])) : []));
  const open = { ownerUserId: null, licence: { not: 'USER' as const } };
  const [chunks, filings] = await Promise.all([
    chunkIds.length ? db.documentChunk.findMany({ where: { id: { in: chunkIds }, filing: open }, select: { id: true } }) : [],
    filingIds.length ? db.filing.findMany({ where: { id: { in: filingIds }, ...open }, select: { id: true } }) : [],
  ]);
  const [openChunks, openFilings] = [new Set(chunks.map((c) => c.id)), new Set(filings.map((f) => f.id))];
  const why = (b: BoardBlock): string | null => {
    if (b.type === 'quotes') return b.passages.every((p) => openChunks.has(p.chunkId)) ? null : 'It quotes a document that only you can read.';
    if (b.type !== 'note') return null;
    if (b.by === 'PERSON') return 'It is your own note.';
    if (b.citations.some((c) => c.provenance.licence === 'USER' || (c.type === 'passage' && !openFilings.has(c.filingId)))) return 'It rests on your documents, holdings or saved work.';
    return ABOUT_THEM.test(b.text) ? 'It speaks about your holdings or saved work.' : null;
  };
  return new Map(board.blocks.flatMap((b) => { const reason = why(b); return reason ? [[b.id, reason] as const] : []; }));
}

/** A note is words from one day. It is not shown once a figure it cites is no longer what it was, or can no longer be looked up. */
async function staleNotes(board: Board): Promise<Set<string>> {
  const notes = board.blocks.filter((b) => b.type === 'note');
  const refs = notes.flatMap((b) => b.citations.flatMap((c) => (c.type === 'fact' ? c.basis ?? [] : [])));
  const history = refs.length ? await getHistory([...new Set(refs.map((r) => r.instrumentId))], [...new Set(refs.map((r) => r.metricKey))]) : [];
  const now = new Map(history.flatMap((h) => h.points.map((p) => [`${h.instrument.id}|${p.key}|${p.periodType}|${p.periodEnd.slice(0, 10)}`, p.value] as const)));
  const holds = (r: FigureRef) => { const v = now.get(`${r.instrumentId}|${r.metricKey}|${r.periodType}|${r.periodEnd}`); return v != null && Math.abs(v - r.value) <= 1e-9 * Math.max(1, Math.abs(r.value)); };
  return new Set(notes.filter((b) => b.citations.some((c) => c.type === 'fact' && !(c.basis?.length && c.basis.every(holds)))).map((b) => b.id));
}

/** The person may have typed a title for a block, so titles do not travel. Ours is written from what the block shows. */
const bare = (b: BoardBlock): BoardBlock => { const content = contentOf(b); delete content.title; return { id: b.id, ...content }; };
const OWN_FIGURES = 'It uses figures from a document that only you can read.';
interface Prepared { state: Board; view: Omit<ShareView, 'link'> }
async function prepare(record: BoardRecord, ownerId: string): Promise<Prepared> {
  const { board } = record;
  const [reasons, stale, companies, mine, own] = await Promise.all([privateBlocks(board), staleNotes(board), boardCompanies(board.companyIds, null), resolveBoard(record, ownerId), ownFigures(ownerId, board.companyIds)]);
  // Figures from the owner's own report would be missing for a stranger. The whole block stays out, and the owner is told.
  for (const b of mine.blocks) if (!reasons.has(b.id) && b.data && (holdsPrivate(b.data) || (b.type !== 'price' && b.companyIds.some((id) => own.has(id))))) reasons.set(b.id, OWN_FIGURES);
  for (const id of stale) if (!reasons.has(id)) reasons.set(id, 'A figure it cites has changed since it was written, or cannot be checked again.');
  const title = autoTitle(board.companyIds, companies) || 'Shared board';
  let blocks = board.blocks.filter((b) => !reasons.has(b.id)).map(bare);
  // The last look is at the figures themselves, as a stranger would get them.
  const filled = await resolveBoard({ ...record, board: { ...board, blocks } }, null);
  for (const b of filled.blocks) if (holdsPrivate(b.data)) reasons.set(b.id, OWN_FIGURES);
  blocks = blocks.filter((b) => !reasons.has(b.id));
  const heading = (b: BoardBlock, own: ReadonlyMap<string, BoardCompany> = companies) => headingOf(b, board, own);
  return {
    state: { ...board, title, blocks },
    view: { version: record.version, title, shown: blocks.map((b) => ({ blockId: b.id, heading: heading(b) })), leftOut: board.blocks.flatMap((b): LeftOutBlock[] => (reasons.has(b.id) ? [{ blockId: b.id, heading: heading(b), why: reasons.get(b.id)! }] : [])) },
  };
}
const linkView = (row: { title: string; version: number; createdAt: Date; expiresAt: Date | null } | null): ShareView['link'] => row && { title: row.title, version: row.version, createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt?.toISOString() ?? null, expired: isOver(row) };
const isOver = ({ expiresAt }: { expiresAt: Date | null }) => expiresAt !== null && expiresAt.getTime() <= Date.now();

async function ownBoard(userId: string, id: string): Promise<BoardRecord> {
  const record = await loadBoard(userId, { id });
  if (!record) throw missing();
  return record;
}
export async function getShare(userId: string, id: string): Promise<ShareView> {
  const record = await ownBoard(userId, id);
  const [{ view }, row] = await Promise.all([prepare(record, userId), db.boardShare.findUnique({ where: { boardId: id } })]);
  return { ...view, link: linkView(row) };
}

/** Switches the link on. `path` is given only when a new address was made: this is the one time it can be read. */
export async function shareBoard(userId: string, id: string, input: ShareBoard): Promise<ShareView & { path: string | null }> {
  const record = await ownBoard(userId, id);
  if (record.version !== input.expectedVersion) throw new AppError('CONFLICT', 'The board changed in the meantime. Look at it again before you share it.', { version: record.version });
  const [{ state, view }, old] = await Promise.all([prepare(record, userId), db.boardShare.findUnique({ where: { boardId: id } })]);
  const told = new Set(input.leftOut);
  if (view.leftOut.length !== told.size || view.leftOut.some((b) => !told.has(b.blockId))) throw new AppError('CONFLICT', 'Some parts of this board are private and are left out. Look at the list before you share it.', { leftOut: view.leftOut });
  if (!view.shown.length) throw new AppError('INVALID_INPUT', view.leftOut.length ? 'Everything on this board is private to you, so there is nothing to share.' : 'This board is empty, so there is nothing to share yet.');
  if (input.keepAddress && (!old || isOver(old))) throw new AppError('CONFLICT', 'The old link no longer works. Make a new one.');
  const token = input.keepAddress ? null : randomBytes(32).toString('base64url');
  const title = input.title ?? view.title;
  const data = { title, version: record.version, state: { ...state, title }, expiresAt: input.days === null ? null : new Date(Date.now() + input.days * DAY), createdAt: new Date() };
  const row = token
    ? await db.boardShare.upsert({ where: { boardId: id }, create: { ...data, boardId: id, tokenHash: fingerprint(token) }, update: { ...data, tokenHash: fingerprint(token) } })
    : await db.boardShare.update({ where: { boardId: id }, data });
  return { ...view, link: linkView(row), path: token && `/s/${token}` };
}
/** Switching off forgets the link altogether. A new one gets a new address, so an old one never comes back to life. */
export async function stopSharing(userId: string, id: string): Promise<void> {
  if (!(await db.boardShare.deleteMany({ where: { boardId: id, board: { userId } } })).count) await ownBoard(userId, id);
}

/** The link and the board it may show now, without notes whose figures have changed since. */
async function sharedRow(token: string) {
  const row = isToken(token) ? await db.boardShare.findUnique({ where: { tokenHash: fingerprint(token) } }) : null;
  if (!row || isOver(row)) return null;
  const all = boardSchema.parse(row.state);
  const stale = await staleNotes(all);
  return { ...row, board: { ...all, blocks: all.blocks.filter((b) => !stale.has(b.id)) } };
}
/** Null for an address that never existed, was switched off or has ended. Nobody is told which. */
export async function openShared(token: string): Promise<SharedBoard | null> {
  const row = await sharedRow(token);
  if (!row) return null;
  const { board } = row;
  const { title, version, updatedAt, companies, blocks } = await resolveBoard({ id: '', conversationId: '', version: row.version, canUndo: false, canRedo: false, updatedAt: row.createdAt, board }, null);
  const safe = blocks.filter((b: ResolvedBlock) => !holdsPrivate(b.data));
  return { title, version, updatedAt, companies, board: { ...board, blocks: board.blocks.filter((b) => safe.some((s) => s.id === b.id)) }, blocks: safe, sharedAt: row.createdAt.toISOString() };
}
/** Puts a copy in the account of whoever opened the link. It is theirs: changing it changes nothing for the owner. */
export async function copyShared(userId: string, token: string): Promise<{ boardId: string; conversationId: string }> {
  const row = await sharedRow(token);
  if (!row) throw new AppError('NOT_FOUND', 'This link no longer works. Ask the person who sent it for a new one.');
  const { board } = row;
  const conversationId = randomUUID();
  await db.conversation.create({ data: { id: conversationId, userId, title: board.title, instrumentId: board.companyIds[0] ?? null } });
  try {
    const saved = await insertBoard({ userId, by: 'PERSON' }, conversationId, newBoard(board.title), { operations: [], board });
    if (!saved) throw missing();
    return { boardId: saved.id, conversationId };
  } catch (e) {
    await db.conversation.deleteMany({ where: { id: conversationId, userId, messages: { none: {} } } });
    throw e;
  }
}
