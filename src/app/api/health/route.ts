import { withoutDatabase } from '@/lib/database-url';
import { db } from '@/server/db';
import { log } from '@/server/lib/log';

/**
 * Is this deployment able to work? Says whether there is a database, whether it answers and whether it has the newest tables this build needs.
 * Deliberately not built with route(): that touches tables which may be the very thing that is missing.
 */
export async function GET(): Promise<Response> {
  const wanted = process.env.LATEST_MIGRATION ?? '';
  let database: 'ok' | 'behind' | 'unreachable' | 'not_set' = 'ok';
  if (withoutDatabase()) database = 'not_set';
  else try {
    await db.$queryRaw`SELECT 1`;
    const done = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM _prisma_migrations WHERE migration_name = ${wanted} AND finished_at IS NOT NULL`.catch(() => [{ n: 0 }]);
    if (!done[0]?.n) database = 'behind';
  } catch (error) {
    database = 'unreachable';
    log.error('health.database', { message: error instanceof Error ? error.name : 'unknown' });
  }
  return Response.json({ ok: database === 'ok', database, preview: Boolean(process.env.PREVIEW_URLS), commit: (process.env.BUILD_COMMIT ?? '').slice(0, 12) || null }, { status: database === 'ok' ? 200 : 503, headers: { 'cache-control': 'no-store' } });
}
