import 'server-only';
import { clientIp } from '@/server/lib/client-ip';
import { createHash } from 'node:crypto';
import type { AskRequest } from '@/contracts';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { rateLimit } from '@/server/lib/rate-limit';
import { isPaying } from './budget';
import { FREE_DEEP_PER_ADDRESS, PLANS_PER_ADDRESS, PLANS_PER_PERSON } from './config';

/** The address is stored only as a hash. */
const addressKey = (req: Request) => createHash('sha256').update(clientIp(req.headers)).digest('hex').slice(0, 24);
async function limit(key: string, max: number, message: string): Promise<void> {
  try { await rateLimit(key, { max, windowSec: 86_400 }); } catch (e) {
    if (e instanceof AppError && e.code === 'RATE_LIMITED') throw new AppError('RATE_LIMITED', message);
    throw e;
  }
}

/** Making a plan is free, within reason. A reconnect sends the same request again and does not count twice. */
export async function throttlePlans(userId: string, request: AskRequest, req: Request): Promise<void> {
  if (request.depth !== 'deep' || request.plan) return;
  if (await db.aiRun.count({ where: { idempotencyKey: `ask:${userId}:${request.idempotencyKey}` } })) return;
  const text = 'You have asked for many reports today. You can ask for a quick answer now, start a plan that is waiting, or try again tomorrow.';
  await limit(`plans:${userId}`, PLANS_PER_PERSON, text);
  if (!(await isPaying(userId))) await limit(`plans-from:${addressKey(req)}`, PLANS_PER_ADDRESS, text);
}
/** Keeps one person with many new accounts from using every free full report. Asked when a plan is approved and can start, so plans that are put aside never count. */
export async function throttleFreeDeep(userId: string, req: Request): Promise<void> {
  if (await isPaying(userId)) return;
  await limit(`free-deep:${addressKey(req)}`, FREE_DEEP_PER_ADDRESS, 'Free full reports from this network have reached today’s limit. Your plan stays here, so you can start it tomorrow.');
}
