import 'server-only';
import { createHash } from 'node:crypto';
import { db } from '@/server/db';
import { log } from '@/server/lib/log';
import { notify, type NotificationInput } from '@/server/notifications';
import { countNews, whatsNew, type WhatsNew } from '@/server/whats-new';
import type { Counts } from './job-run';

/** Monday of the week, so a repeated run in the same week adds nothing. */
export function weekKey(now: Date): string {
  const monday = new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * 86_400_000);
  return monday.toISOString().slice(0, 10);
}
export const WHATS_NEW = '/portfolio/whats-new';
/** Counts only. The companies are named on the page, which knows what the person still owns and which documents they still have. */
function noteText(news: WhatsNew): string {
  const { companies, reasons } = countNews(news), are = companies === 1 ? 'company' : 'companies';
  return [
    news.since ? `${companies} ${are} you follow ${companies === 1 ? 'has' : 'have'} something new since you last looked.` : `See how the newest year of ${companies} ${are} you follow compares with the one before.`,
    ...(reasons ? [`${reasons} ${reasons === 1 ? 'reason you wrote down no longer holds' : 'reasons you wrote down no longer hold'}.`] : []),
  ].join(' ');
}
const AT_ONCE = 4;

/** At most one note a week, only for those who chose it, and never the same news twice. It leads to "What's new" and does not count as a look. No email is sent. */
export async function sendDigests(now = new Date()): Promise<Counts> {
  const people = await db.userPreference.findMany({ where: { digest: true }, select: { userId: true }, orderBy: { userId: 'asc' } }), week = `digest:${weekKey(now)}`;
  const before = await db.notification.findMany({ where: { type: 'DIGEST', userId: { in: people.map((p) => p.userId) } }, select: { userId: true, dedupeKey: true } });
  let sent = 0;
  for (let i = 0; i < people.length; i += AT_ONCE) {
    const notes = await Promise.all(people.slice(i, i + AT_ONCE).map(async ({ userId }): Promise<NotificationInput | null> => {
      const mine = before.filter((b) => b.userId === userId).map((b) => b.dedupeKey);
      if (mine.some((k) => k.startsWith(week))) return null;
      // One person whose news cannot be read must not keep the others from theirs.
      const news = await whatsNew(userId, now).catch((e: unknown) => { log.error('digest.failed', { error: e instanceof Error ? e.name : 'unknown' }); return null; });
      if (!news) return null;
      const told = news.companies.flatMap((c) => c.items.map((n) => [c.instrument.id, n.kind, n.title]));
      if (!told.length) return null;
      const mark = createHash('sha256').update(JSON.stringify([userId, told])).digest('base64url').slice(0, 16);
      return mine.some((k) => k.endsWith(`:${mark}`)) ? null : { userId, type: 'DIGEST', title: 'What’s new', href: WHATS_NEW, severity: 'INFO', dedupeKey: `${week}:${mark}`, body: noteText(news) };
    }));
    sent += await notify(notes.filter((n) => n !== null));
  }
  return { people: people.length, sent };
}
