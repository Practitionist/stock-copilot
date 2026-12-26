import 'server-only';
import type { InstrumentRef } from '@/contracts';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { forgetUnfollowed } from '@/server/whats-new/looks';
import { toRef } from '@/server/market/instruments';
import { isUniqueViolation } from './index';

const MAX_WATCHLISTS = 20;
const MAX_ITEMS = 200;
const notFound = () => new AppError('NOT_FOUND', 'We could not find that watchlist.');
export interface WatchlistView { id: string; name: string; items: { instrument: InstrumentRef; addedAt: string }[] }

export async function listWatchlists(userId: string): Promise<WatchlistView[]> {
  const rows = await db.watchlist.findMany({ where: { userId }, include: { items: { include: { instrument: true }, orderBy: { addedAt: 'desc' } } }, orderBy: { createdAt: 'asc' } });
  return rows.map((w) => ({ id: w.id, name: w.name, items: w.items.map((i) => ({ instrument: toRef(i.instrument), addedAt: i.addedAt.toISOString() })) }));
}
const nameTaken = (e: unknown): never => { if (isUniqueViolation(e)) throw new AppError('CONFLICT', 'You already have a watchlist with that name.'); throw e; };

export async function createWatchlist(userId: string, name: string): Promise<{ id: string; name: string }> {
  if ((await db.watchlist.count({ where: { userId } })) >= MAX_WATCHLISTS) throw new AppError('PLAN_LIMIT', `You can keep up to ${MAX_WATCHLISTS} watchlists.`);
  return db.watchlist.create({ data: { userId, name }, select: { id: true, name: true } }).catch(nameTaken);
}
export async function renameWatchlist(userId: string, id: string, name: string): Promise<void> {
  const { count } = await db.watchlist.updateMany({ where: { id, userId }, data: { name } }).catch(nameTaken);
  if (count === 0) throw notFound();
}
export async function deleteWatchlist(userId: string, id: string): Promise<void> {
  if ((await db.watchlist.deleteMany({ where: { id, userId } })).count === 0) throw notFound();
  await forgetUnfollowed(userId);
}
export async function addToWatchlist(userId: string, watchlistId: string, instrumentId: string): Promise<void> {
  const [list, instrument] = await Promise.all([
    db.watchlist.findFirst({ where: { id: watchlistId, userId }, select: { _count: { select: { items: true } } } }),
    db.instrument.findUnique({ where: { id: instrumentId }, select: { id: true } }),
  ]);
  if (!list) throw notFound();
  if (!instrument) throw new AppError('INVALID_INPUT', 'We do not know that company.');
  if (list._count.items >= MAX_ITEMS) throw new AppError('PLAN_LIMIT', `A watchlist can hold up to ${MAX_ITEMS} companies.`);
  await db.watchlistItem.createMany({ data: [{ watchlistId, instrumentId }], skipDuplicates: true });
}
const DEFAULT_LIST = 'My companies';
/** One-tap "Watch": adds to the person's first list, making one if they have none. Safe to repeat. */
export async function followCompany(userId: string, instrumentId: string): Promise<{ watchlist: string }> {
  const first = () => db.watchlist.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true } });
  // Two quick taps can both find no list. The second then uses the one the first has just made.
  const list = (await first()) ?? (await createWatchlist(userId, DEFAULT_LIST).catch(async (e: unknown) => { const made = await first(); if (made) return made; throw e; }));
  await addToWatchlist(userId, list.id, instrumentId);
  return { watchlist: list.name };
}
export async function removeFromWatchlist(userId: string, watchlistId: string, instrumentId: string): Promise<void> {
  if (!(await db.watchlist.findFirst({ where: { id: watchlistId, userId }, select: { id: true } }))) throw notFound();
  await db.watchlistItem.deleteMany({ where: { watchlistId, instrumentId } });
  await forgetUnfollowed(userId);
}
