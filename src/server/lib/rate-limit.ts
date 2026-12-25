import 'server-only';
import { waitText } from '@/lib/wait-text';
import { db, type Tx } from '@/server/db';
import { AppError } from './errors';
interface Rule { max: number; windowSec: number }
/**
 * Fixed window in Postgres, so it holds across serverless instances. `cost` is how much of `max` this one uses. One
 * statement decides and counts, and what is refused is not counted. `on` is for a transaction it belongs to.
 */
export async function rateLimit(key: string, { max, windowSec }: Rule, cost = 1, on: Tx = db): Promise<void> {
  const now = Date.now();
  const windowStart = now - windowSec * 1000;
  const counted = await on.$queryRaw<unknown[]>`
    INSERT INTO better_auth_rate_limits AS l (id, key, count, last_request) VALUES (gen_random_uuid()::text, ${`app:${key}`}, ${cost}, ${now})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN l.last_request < ${windowStart} THEN ${cost} ELSE l.count + ${cost} END,
      last_request = CASE WHEN l.last_request < ${windowStart} THEN ${now} ELSE l.last_request END
      WHERE l.last_request < ${windowStart} OR l.count + ${cost} <= ${max}
    RETURNING 1`;
  if (counted.length === 0) throw await refusal(key, windowStart, on);
}
async function refusal(key: string, windowStart: number, on: Tx): Promise<AppError> {
  const row = await on.rateLimit.findUnique({ where: { key: `app:${key}` }, select: { lastRequest: true } });
  return new AppError('RATE_LIMITED', `Too many requests. Please wait ${waitText((Number(row?.lastRequest ?? windowStart) - windowStart) / 1000)} and try again.`);
}

/**
 * What one person may make the database and the file store send in an hour, for the few things that send megabytes. The
 * free plan sends 5 GB a month and then stops, for everyone. One thing larger than the limit still fits in a fresh hour.
 * Counted in quarters of a megabyte, because pages of a large report are sent in pieces of that size.
 */
export const TRANSFER_UNITS = 4;
/** Not `transfer:`, which counted whole megabytes. A count under that name would be read as a quarter of what it was. */
const sentTo = (userId: string) => `sent:${userId}`;
const TRANSFER: Rule = { max: 200 * TRANSFER_UNITS, windowSec: 3600 };
const megabytes = (bytes: number) => Math.min(Math.max(Math.ceil(bytes / 1024 / 1024), 1) * TRANSFER_UNITS, TRANSFER.max);
/** Before every read of a stored file. */
export const spendTransfer = (userId: string, bytes: number, on?: Tx) => rateLimit(sentTo(userId), TRANSFER, megabytes(bytes), on);
/** Before a part of a stored file is sent, with what the store really sends. */
export const spendPart = (userId: string, bytes: number) => rateLimit(sentTo(userId), TRANSFER, Math.max(1, Math.ceil(bytes * TRANSFER_UNITS / 1024 / 1024)));
/** Before an upload that will be read back: refuses, without counting anything, what could not be read. */
export async function assertTransferLeft(userId: string, bytes: number): Promise<void> {
  const key = sentTo(userId), windowStart = Date.now() - TRANSFER.windowSec * 1000;
  const full = await db.rateLimit.count({ where: { key: `app:${key}`, lastRequest: { gte: windowStart }, count: { gt: TRANSFER.max - megabytes(bytes) } } });
  if (full) throw await refusal(key, windowStart, db);
}
/** For the download of a person's own data. Apart from the rest: their right to it does not depend on what they uploaded. */
export const spendExport = (userId: string, bytes: number) => rateLimit(`export-sent:${userId}`, TRANSFER, megabytes(bytes));

/** For screens that read a few hundred kilobytes each time: ten a minute for an hour, which only a program reaches. Says how long to wait, or null. */
export async function tooManyViews(userId: string): Promise<string | null> {
  try { await rateLimit(`views:${userId}`, { max: 600, windowSec: 3600 }); return null; } catch (e) { if (e instanceof AppError && e.code === 'RATE_LIMITED') return e.message; throw e; }
}

const LONGEST_WINDOW_MS = 2 * 86_400_000; // our own limits run for up to a day
/**
 * The limits Better Auth applies to its own routes, decided in one statement. Its built-in database storage needs
 * five or six trips to the database for each request. Same rule: refused calls do not extend the wait.
 */
export async function consumeAuthLimit(key: string, rule: { window: number; max: number }): Promise<{ allowed: boolean; retryAfter: number | null }> {
  const now = Date.now();
  const windowMs = rule.window * 1000;
  const windowStart = now - windowMs;
  const tidy = Math.random() < 0.02;
  const [row] = await db.$queryRaw<{ count: number; last: bigint }[]>`
    WITH old AS (DELETE FROM better_auth_rate_limits WHERE ${tidy} AND last_request < ${now - LONGEST_WINDOW_MS} AND key <> ${key})
    INSERT INTO better_auth_rate_limits AS l (id, key, count, last_request) VALUES (gen_random_uuid()::text, ${key}, 1, ${now})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN l.last_request <= ${windowStart} THEN 1 ELSE LEAST(l.count, ${rule.max}) + 1 END,
      last_request = CASE WHEN l.last_request <= ${windowStart} OR l.count < ${rule.max} THEN ${now} ELSE l.last_request END
    RETURNING count, last_request AS last`;
  if (row.count <= rule.max) return { allowed: true, retryAfter: null };
  return { allowed: false, retryAfter: Math.max(1, Math.ceil((Number(row.last) + windowMs - now) / 1000)) };
}
