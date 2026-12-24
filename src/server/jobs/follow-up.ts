import 'server-only';
import { db } from '@/server/db';
import type { Counts } from './job-run';

const RECENT_MS = 14 * 86_400_000;

/** Shared filings from the last two weeks whose text we hold, oldest first. */
export async function recentFilings(instrumentId: string, now = Date.now()): Promise<string[]> {
  const rows = await db.filing.findMany({ where: { instrumentId, ownerUserId: null, status: 'INDEXED', filedAt: { gte: new Date(now - RECENT_MS) } }, orderBy: [{ filedAt: 'asc' }, { id: 'asc' }], select: { id: true } });
  return rows.map((r) => r.id);
}

/**
 * What theses should be checked against: each recent filing (reasons written as text are read against that
 * filing alone), the newest figures, and the newest price. A thesis is checked once per key, so sending the
 * same keys every day does nothing, and a check missed because a server stopped is made by the next run.
 */
export async function recheckKeys(instrumentId: string, barsAdded: number): Promise<string[]> {
  const [filings, statement, bar] = await Promise.all([
    recentFilings(instrumentId),
    db.statementPeriod.findFirst({ where: { instrumentId }, orderBy: [{ createdAt: 'desc' }, { periodEnd: 'desc' }, { id: 'asc' }], select: { id: true } }),
    barsAdded > 0 ? db.priceBar.findFirst({ where: { instrumentId }, orderBy: { date: 'desc' }, select: { date: true } }) : null,
  ]);
  return [...filings, ...(statement ? [`statement:${statement.id}`] : []), ...(bar ? [`price:${bar.date.toISOString().slice(0, 10)}`] : [])];
}

/** A function may run for 300 s, and one model call can take 90 s with its fallback. No new work starts after this. */
export const WORK_MS = 200_000;

/** Loaded on use: these modules read market data, so static imports would be circular. */
export async function followUp(instrumentId: string, barsAdded: number): Promise<{ checked: number; changed: number; guidanceSaved: number; guidanceSettled: number }> {
  const deadline = Date.now() + WORK_MS;
  const [{ recheckForInstrument }, { guidanceService }] = await Promise.all([import('@/server/thesis/recheck'), import('@/server/guidance')]);
  const total = { checked: 0, changed: 0, guidanceSaved: 0, guidanceSettled: 0 };
  for (const key of await recheckKeys(instrumentId, barsAdded)) {
    const r = await recheckForInstrument(instrumentId, key, { deadline });
    total.checked += r.checked;
    total.changed += r.changed;
  }
  // Old promises are settled against the new figures before new ones are read.
  total.guidanceSettled = (await guidanceService.resolveGuidance(instrumentId)).settled;
  for (const id of await recentFilings(instrumentId)) {
    if (Date.now() > deadline) break;
    const r = await guidanceService.extractGuidance(id, { deadline });
    if (r.status === 'done') total.guidanceSaved += r.saved;
    else if (r.reason === 'not_configured' || r.reason === 'budget') break;
  }
  return total;
}

const READS_PER_RUN = 20;
/** Works through older filings a few at a time, so a newly covered company fills in without one large AI bill. */
export async function extractGuidanceBacklog(now = Date.now(), workMs = WORK_MS): Promise<Counts> {
  const deadline = Date.now() + workMs;
  const { guidanceService } = await import('@/server/guidance');
  const filings = await db.$queryRaw<{ id: string }[]>`
    SELECT f.id FROM filings f WHERE f.owner_user_id IS NULL AND f.status = 'INDEXED' AND f.instrument_id IS NOT NULL AND f.filed_at >= ${new Date(now - 400 * 86_400_000)}
      -- Done means every batch was stored, not that one was read.
      AND NOT EXISTS (
        SELECT 1 FROM ai_runs r WHERE r.kind = 'GUIDANCE_EXTRACT' AND r.status = 'SUCCEEDED' AND r.input->>'filingId' = f.id AND r.input->>'saved' = 'true'
        GROUP BY r.input->>'batches' HAVING count(DISTINCT r.input->>'batch') >= (r.input->>'batches')::int)
    ORDER BY f.filed_at DESC, f.id LIMIT 300`;
  let read = 0, saved = 0, failures = 0;
  let reason: string | null = null;
  for (const { id } of filings) {
    if (Date.now() > deadline) { reason = 'out_of_time'; break; }
    const r = await guidanceService.extractGuidance(id, { deadline });
    if (r.status === 'done') { read += 1; saved += r.saved; if (read >= READS_PER_RUN) break; continue; }
    // Filings with no forward-looking text cost nothing and are passed over.
    // One filing the model cannot handle must not hold up the rest; three in a row means something is wrong.
    if (r.reason === 'failed' && (failures += 1) < 3) continue;
    if (r.reason !== 'no_text' && r.reason !== 'already_done' && r.reason !== 'private_upload') { reason = r.reason; break; }
  }
  let settled = 0;
  for (const { instrumentId } of await db.guidanceItem.findMany({ where: { status: 'OPEN' }, distinct: ['instrumentId'], select: { instrumentId: true }, take: 500 })) { if (Date.now() > deadline + 30_000) { reason ??= 'out_of_time'; break; } settled += (await guidanceService.resolveGuidance(instrumentId)).settled; }
  return { read, saved, settled, reason };
}
