import 'server-only';
import { screenQuerySchema, type ScreenQuery } from '@/contracts';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { lookSchema, PLAIN_LOOK, type Look } from './look';

const MAX_SAVED = 50;
export interface SavedScreenView { id: string; name: string; query: ScreenQuery; look: Look }

/** Kept beside the filters. Screens saved before there were views open as a list. */
const lookOf = (stored: unknown): Look => lookSchema.safeParse((stored as { look?: unknown } | null)?.look ?? {}).data ?? PLAIN_LOOK;

export async function listSaved(userId: string): Promise<SavedScreenView[]> {
  const rows = await db.savedScreen.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
  // A saved screen that names a metric we no longer compute is left out rather than run wrongly.
  return rows.flatMap((r) => { const q = screenQuerySchema.safeParse(r.query); return q.success ? [{ id: r.id, name: r.name, query: q.data, look: lookOf(r.query) }] : []; });
}

export async function saveScreen(userId: string, name: string, query: ScreenQuery, look: Look): Promise<void> {
  if ((await db.savedScreen.count({ where: { userId } })) >= MAX_SAVED) throw new AppError('PLAN_LIMIT', `You can keep up to ${MAX_SAVED} screens. Delete one first.`);
  await db.savedScreen.create({ data: { userId, name, query: { ...query, page: 1, look } } });
}

export async function deleteScreen(userId: string, id: string): Promise<void> {
  if ((await db.savedScreen.deleteMany({ where: { id, userId } })).count === 0) throw new AppError('NOT_FOUND', 'That saved screen no longer exists.');
}
