import 'server-only';
import { displayName } from '@/lib/company-name';
import { db } from '@/server/db';
import { visibleFiling } from '@/server/filings/list';
import { visibleLicences } from '@/server/policy';

export interface NotificationView { id: string; type: string; title: string; body: string; href: string; severity: 'INFO' | 'WATCH' | 'ACTION'; read: boolean; createdAt: string }
export const INBOX_FILTERS = { all: null, theses: ['THESIS_CHANGED'], filings: ['NEW_FILING', 'GUIDANCE_RESOLVED'], results: ['RESULTS_DUE'], other: ['DIGEST', 'BILLING'] } as const;
export type InboxFilter = keyof typeof INBOX_FILTERS;
export const INBOX_PAGE = 30;

const severity = (s: string): NotificationView['severity'] => (s === 'WATCH' || s === 'ACTION' ? s : 'INFO');
/** Only paths inside the app are followed, whatever is stored. */
const safeHref = (href: string) => (/^\/(?!\/)/.test(href) ? href : '/inbox');

export const countUnread = (userId: string) => db.notification.count({ where: { userId, readAt: null } });

export async function listNotifications(userId: string, opts: { filter?: InboxFilter; unreadOnly?: boolean; page?: number; take?: number } = {}): Promise<{ rows: NotificationView[]; total: number }> {
  const types = INBOX_FILTERS[opts.filter ?? 'all'];
  const where = { userId, ...(types ? { type: { in: [...types] } } : {}), ...(opts.unreadOnly ? { readAt: null } : {}) };
  const take = opts.take ?? INBOX_PAGE;
  const [rows, total] = await Promise.all([
    db.notification.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, skip: ((opts.page ?? 1) - 1) * take }),
    db.notification.count({ where }),
  ]);
  return { total, rows: rows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, href: safeHref(n.href), severity: severity(n.severity), read: n.readAt !== null, createdAt: n.createdAt.toISOString() })) };
}

/** The person's theses with their reasons, to draw the one a message is about. */
export const thesisReasons = (userId: string) => db.thesis.findMany({
  where: { userId, status: { not: 'ARCHIVED' } }, relationLoadStrategy: 'join',
  select: { id: true, instrumentId: true, claims: { select: { text: true, kind: true, metricKey: true, operator: true, threshold: true, periodType: true } } },
});

/** Companies a person follows: on a watchlist, held, or with an active thesis. */
export async function followedIds(userId: string): Promise<string[]> {
  const [watched, held, theses] = await Promise.all([
    db.watchlistItem.findMany({ where: { watchlist: { userId } }, select: { instrumentId: true } }),
    db.holding.findMany({ where: { portfolio: { userId } }, select: { instrumentId: true } }),
    db.thesis.findMany({ where: { userId, status: { not: 'ARCHIVED' } }, select: { instrumentId: true } }),
  ]);
  return [...new Set([...watched, ...held, ...theses].map((r) => r.instrumentId))];
}

export interface FollowedItem { id: string; title: string; date: string; company: { name: string; exchange: string; symbol: string } }
const day = (d: Date) => d.toISOString().slice(0, 10);
const tidy = (c: FollowedItem['company']) => ({ ...c, name: displayName(c.name) });
const company = { select: { name: true, exchange: true, symbol: true } } as const;

export async function upcomingResults(ids: readonly string[], take = 8): Promise<FollowedItem[]> {
  if (ids.length === 0) return [];
  const rows = await db.corporateEvent.findMany({ where: { instrumentId: { in: [...ids] }, type: 'RESULTS', date: { gte: new Date(day(new Date())) }, licence: { in: visibleLicences() } }, include: { instrument: company }, orderBy: { date: 'asc' }, take });
  return rows.map((r) => ({ id: r.id, title: r.title, date: day(r.date), company: tidy(r.instrument) }));
}

const RECENT_DAYS = 30;
/** Reports and announcements filed lately. Uploads never appear, whoever made them. */
export async function recentFilings(ids: readonly string[], take = 6): Promise<FollowedItem[]> {
  if (ids.length === 0) return [];
  const rows = await db.filing.findMany({
    where: { AND: [visibleFiling(null), { instrumentId: { in: [...ids] }, filedAt: { gte: new Date(Date.now() - RECENT_DAYS * 86_400_000) } }] },
    include: { instrument: company }, orderBy: { filedAt: 'desc' }, take,
  });
  return rows.flatMap((r) => (r.instrument && r.filedAt ? [{ id: r.id, title: r.title, date: day(r.filedAt), company: tidy(r.instrument) }] : []));
}
