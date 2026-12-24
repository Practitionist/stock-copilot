import 'server-only';
import { db, type Tx } from '@/server/db';
import { AppError } from '@/server/lib/errors';

export type NotificationType = 'THESIS_CHANGED' | 'NEW_FILING' | 'GUIDANCE_RESOLVED' | 'RESULTS_DUE' | 'DIGEST' | 'BILLING';
export type NotificationSeverity = 'INFO' | 'WATCH' | 'ACTION';
export interface NotificationInput { userId: string; type: NotificationType; title: string; body: string; href: string; severity?: NotificationSeverity; dedupeKey: string }
export interface NotificationView { id: string; type: string; title: string; body: string; href: string; severity: NotificationSeverity; readAt: string | null; createdAt: string }

/** Safe to call twice: one row per user and dedupeKey. Returns how many were new. */
export async function notify(items: readonly NotificationInput[], tx: Tx | typeof db = db): Promise<number> {
  if (!items.length) return 0;
  for (const i of items) if (!/^\/(?!\/)/.test(i.href)) throw new Error('Notification links must stay inside the app');
  const { count } = await tx.notification.createMany({ data: items.map((i) => ({ ...i, title: i.title.slice(0, 160), body: i.body.slice(0, 500), severity: i.severity ?? 'INFO' })), skipDuplicates: true });
  return count;
}

export async function listNotifications(userId: string, { limit = 50, before, unreadOnly = false }: { limit?: number; before?: string; unreadOnly?: boolean } = {}): Promise<{ items: NotificationView[]; unread: number; nextCursor: string | null }> {
  const [rows, unread] = await Promise.all([
    db.notification.findMany({ where: { userId, ...(unreadOnly ? { readAt: null } : {}) }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1, ...(before ? { cursor: { id: before, userId }, skip: 1 } : {}) }),
    db.notification.count({ where: { userId, readAt: null } }),
  ]);
  const page = rows.slice(0, limit);
  return {
    unread, nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    items: page.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, href: n.href, severity: n.severity as NotificationSeverity, readAt: n.readAt?.toISOString() ?? null, createdAt: n.createdAt.toISOString() })),
  };
}

/** Marks one as read, or all of them when `id` is null. */
export async function markRead(userId: string, id: string | null): Promise<{ unread: number }> {
  if (id !== null && !(await db.notification.count({ where: { id, userId } }))) throw new AppError('NOT_FOUND', 'We could not find that notification.');
  await db.notification.updateMany({ where: { userId, readAt: null, ...(id ? { id } : {}) }, data: { readAt: new Date() } });
  return { unread: await db.notification.count({ where: { userId, readAt: null } }) };
}

/** Everyone who follows a company through an active thesis or a watchlist. */
export async function followersOf(instrumentId: string): Promise<string[]> {
  const [theses, watched] = await Promise.all([
    db.thesis.findMany({ where: { instrumentId, status: { not: 'ARCHIVED' } }, select: { userId: true }, distinct: ['userId'] }),
    db.watchlistItem.findMany({ where: { instrumentId }, select: { watchlist: { select: { userId: true } } } }),
  ]);
  return [...new Set([...theses.map((t) => t.userId), ...watched.map((w) => w.watchlist.userId)])];
}
