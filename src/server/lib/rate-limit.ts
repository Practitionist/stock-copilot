import 'server-only';
import { waitText } from '@/lib/wait-text';
import { db } from '@/server/db';
import { AppError } from './errors';
/** Fixed window in Postgres, so it holds across serverless instances. `cost` is how much of `max` this one uses. */
export async function rateLimit(key: string, { max, windowSec }: { max: number; windowSec: number }, cost = 1): Promise<void> {
  const now = Date.now();
  const windowStart = now - windowSec * 1000;
  const rows = await db.$queryRaw<{ count: number; last: bigint }[]>`
    INSERT INTO better_auth_rate_limits (id, key, count, last_request) VALUES (gen_random_uuid()::text, ${`app:${key}`}, ${cost}, ${now})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN better_auth_rate_limits.last_request < ${windowStart} THEN ${cost} ELSE better_auth_rate_limits.count + ${cost} END,
      last_request = CASE WHEN better_auth_rate_limits.last_request < ${windowStart} THEN ${now} ELSE better_auth_rate_limits.last_request END
    RETURNING count, last_request AS last`;
  const [row] = rows;
  if (row && row.count > max) throw new AppError('RATE_LIMITED', `Too many requests. Please wait ${waitText((Number(row.last) - windowStart) / 1000)} and try again.`);
}

const TRANSFER_MB = 200;
/**
 * What one person may make the database and the file store send in an hour, for the few things that send megabytes. The
 * free plan sends 5 GB a month and then stops, for everyone. One thing larger than the limit still fits in a fresh hour.
 */
export const spendTransfer = (userId: string, bytes: number) => rateLimit(`transfer:${userId}`, { max: TRANSFER_MB, windowSec: 3600 }, Math.min(Math.max(Math.ceil(bytes / 1024 / 1024), 1), TRANSFER_MB));

/** For screens that read a few hundred kilobytes each time: ten a minute for an hour, which only a program reaches. */
export const limitViews = (userId: string) => rateLimit(`views:${userId}`, { max: 600, windowSec: 3600 });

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
