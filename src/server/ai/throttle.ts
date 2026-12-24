import 'server-only';
import { clientIp } from '@/server/lib/client-ip';
import { createHash } from 'node:crypto';
import type { AskRequest } from '@/contracts';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { rateLimit } from '@/server/lib/rate-limit';
import { isPaying } from './budget';
import { FREE_DEEP_PER_ADDRESS } from './config';

/** Keeps one person with many new accounts from using every free full report. The address is stored only as a hash. */
export async function throttleFreeDeep(userId: string, request: AskRequest, req: Request): Promise<void> {
  if (request.depth !== 'deep' || await isPaying(userId)) return;
  // A reconnect sends the same request again and must not count twice.
  if (await db.aiRun.count({ where: { idempotencyKey: `ask:${userId}:${request.idempotencyKey}` } })) return;
  const address = clientIp(req.headers);
  const key = createHash('sha256').update(address).digest('hex').slice(0, 24);
  try { await rateLimit(`free-deep:${key}`, { max: FREE_DEEP_PER_ADDRESS, windowSec: 86_400 }); } catch (e) {
    if (e instanceof AppError && e.code === 'RATE_LIMITED') throw new AppError('RATE_LIMITED', 'Free full reports from this network have reached today’s limit. You can ask for a quick answer now, or try again tomorrow.');
    throw e;
  }
}
