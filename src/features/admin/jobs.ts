import 'server-only';
import { db } from '@/server/db';

/** The last runs of every job, newest first. Error text is cut short: it is for spotting, the log has the rest. */
export async function jobHistory(take = 100) {
  const rows = await db.jobRun.findMany({ orderBy: { startedAt: 'desc' }, take });
  return rows.map((r) => ({
    id: r.id, name: r.name, status: r.status, startedAt: r.startedAt.toISOString(), seconds: r.finishedAt ? Math.round((r.finishedAt.getTime() - r.startedAt.getTime()) / 1000) : null,
    counts: Object.entries((r.counts ?? {}) as Record<string, unknown>).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ${v as number}`).join(', '),
    error: r.error?.slice(0, 200) ?? null,
  }));
}
