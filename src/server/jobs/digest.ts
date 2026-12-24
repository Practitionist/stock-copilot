import 'server-only';
import { db } from '@/server/db';
import { notify, type NotificationInput } from '@/server/notifications';
import { visibleLicences } from '@/server/policy';
import type { Counts } from './job-run';

const WEEK_MS = 7 * 86_400_000;
/** Monday of the week, so a repeated run in the same week adds nothing. */
export function weekKey(now: Date): string {
  const monday = new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * 86_400_000);
  return monday.toISOString().slice(0, 10);
}
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One in-app note a week, only when something happened to a company the person follows. No email is sent. */
export async function sendDigests(now = new Date()): Promise<Counts> {
  const since = new Date(now.getTime() - WEEK_MS);
  const [filings, checks] = await Promise.all([
    db.$queryRaw<{ userId: string; filings: number; companies: number }[]>`
      WITH followed AS (
        SELECT w.user_id, i.instrument_id FROM watchlist_items i JOIN watchlists w ON w.id = i.watchlist_id
        UNION SELECT p.user_id, h.instrument_id FROM holdings h JOIN investor_portfolios p ON p.id = h.portfolio_id
        UNION SELECT t.user_id, t.instrument_id FROM theses t WHERE t.status <> 'ARCHIVED')
      SELECT f.user_id AS "userId", count(*)::int AS filings, count(DISTINCT f.instrument_id)::int AS companies
      FROM followed f JOIN filings d ON d.instrument_id = f.instrument_id
      WHERE d.owner_user_id IS NULL AND d.licence::text = ANY(${visibleLicences()}) AND d.filed_at >= ${since} AND d.filed_at <= ${now} GROUP BY f.user_id`,
    db.$queryRaw<{ userId: string; attention: number }[]>`
      SELECT user_id AS "userId", count(*)::int AS attention FROM theses WHERE status IN ('WATCH', 'BROKEN') AND last_checked_at >= ${since} GROUP BY user_id`,
  ]);
  const byUser = new Map<string, { filings: number; companies: number; attention: number }>();
  for (const f of filings) byUser.set(f.userId, { filings: f.filings, companies: f.companies, attention: 0 });
  for (const c of checks) byUser.set(c.userId, { filings: 0, companies: 0, ...byUser.get(c.userId), attention: c.attention });
  const optedOut = new Set((await db.userPreference.findMany({ where: { userId: { in: [...byUser.keys()] }, digest: false }, select: { userId: true } })).map((p) => p.userId));

  const data = [...byUser].filter(([userId]) => !optedOut.has(userId)).map(([userId, d]): NotificationInput => ({
    userId, type: 'DIGEST', title: 'Your week', href: '/inbox', severity: 'INFO', dedupeKey: `digest:${weekKey(now)}`,
    body: [
      ...(d.filings > 0 ? [`${count(d.filings, 'new filing', 'new filings')} from ${count(d.companies, 'company', 'companies')} you follow.`] : []),
      ...(d.attention > 0 ? [`${count(d.attention, 'thesis needs', 'theses need')} a look after this week’s checks.`] : []),
    ].join(' '),
  }));
  const sent = await notify(data);
  return { people: byUser.size, sent };
}
