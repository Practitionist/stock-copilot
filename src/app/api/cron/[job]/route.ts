import { createHash, timingSafeEqual } from 'node:crypto';
import { env } from '@/server/env';
import { triggerJob } from '@/server/jobs';
import { AppError } from '@/server/lib/errors';
import { route } from '@/server/lib/route';

export const maxDuration = 300;
/** Hashing first gives both sides the same length, so neither the length nor the content leaks through timing. */
const digest = (s: string) => createHash('sha256').update(s).digest();

/** Called by the scheduler with `Authorization: Bearer <CRON_SECRET>`. Without a secret set, nobody can call it. */
export const GET = route<never, 'public', { job: string }>({ access: 'public' }, async ({ req, params }) => {
  const secret = env().CRON_SECRET;
  if (!secret || secret.length < 16) throw new AppError('NOT_CONFIGURED', 'Scheduled jobs are not configured.');
  if (!timingSafeEqual(digest(req.headers.get('authorization') ?? ''), digest(`Bearer ${secret}`))) throw new AppError('UNAUTHENTICATED', 'Not allowed.');
  const result = await triggerJob(params.job);
  if (!result) throw new AppError('NOT_FOUND', 'There is no such job.');
  return Response.json(result, { status: result.status === 'FAILED' ? 500 : 200, headers: { 'cache-control': 'no-store' } });
});
