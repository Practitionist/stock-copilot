import 'server-only';
import { db } from '@/server/db';
import { log } from '@/server/lib/log';

export type Counts = Record<string, number | string | null>;
const errorText = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : 'Unknown error').slice(0, 500);

/** Returns null when the same job started recently and has not finished, so overlapping schedules do nothing. */
export async function startJob(name: string, overlapMs = 30 * 60_000): Promise<string | null> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`job:${name}`}, 0))`;
    if (await tx.jobRun.findFirst({ where: { name, status: 'RUNNING', startedAt: { gt: new Date(Date.now() - overlapMs) } }, select: { id: true } })) return null;
    return (await tx.jobRun.create({ data: { name }, select: { id: true } })).id;
  });
}
export async function finishJob(id: string, status: 'SUCCEEDED' | 'FAILED', counts: Counts, error: string | null = null): Promise<void> {
  await db.jobRun.updateMany({ where: { id, status: 'RUNNING' }, data: { status, counts, error, finishedAt: new Date() } });
}

export type JobOutcome = { status: 'SUCCEEDED' | 'FAILED'; jobRunId: string; counts: Counts; error: string | null } | { status: 'SKIPPED'; jobRunId: null; counts: Counts; error: null };

/** Runs a short job inside one request and records what happened. Errors are recorded, not thrown. */
export async function runJob(name: string, work: () => Promise<Counts>): Promise<JobOutcome> {
  const jobRunId = await startJob(name);
  if (!jobRunId) return { status: 'SKIPPED', jobRunId: null, counts: {}, error: null };
  try {
    const counts = await work();
    await finishJob(jobRunId, 'SUCCEEDED', counts);
    return { status: 'SUCCEEDED', jobRunId, counts, error: null };
  } catch (e) {
    const error = errorText(e);
    await finishJob(jobRunId, 'FAILED', {}, error);
    log.error('job.failed', { name, jobRunId });
    return { status: 'FAILED', jobRunId, counts: {}, error };
  }
}
