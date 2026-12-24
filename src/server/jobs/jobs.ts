import 'server-only';
import { db } from '@/server/db';
import { indiaVendorProvider } from '@/server/market/providers/india-vendor/adapter';
import { rankIndiaTop500, readCompanyList, upsertInstruments } from '@/server/market/company-list';
import type { Counts } from './job-run';

/** Loads the company list: ours, plus the private one when INSTRUMENT_LIST_SOURCE is set. */
export async function refreshInstruments(): Promise<Counts> {
  const { total, changed } = await upsertInstruments(await readCompanyList());
  return { total, changed };
}

export async function rankIndia(): Promise<Counts> {
  const { ranked, reason } = await rankIndiaTop500();
  return { ranked, reason };
}

const REFRESH_AFTER_MS = 20 * 3_600_000;
/**
 * Which companies to refresh now: those someone follows, then those already covered, least recently
 * checked first. Companies nobody asked about are never loaded on speculation.
 */
export async function coverageTargets(limit = 40): Promise<string[]> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    WITH followed AS (
      SELECT instrument_id FROM watchlist_items UNION SELECT instrument_id FROM holdings
      UNION SELECT instrument_id FROM theses WHERE status <> 'ARCHIVED'),
    checked AS (SELECT instrument_id, max(computed_at) AS at FROM metric_values GROUP BY instrument_id)
    SELECT i.id FROM instruments i LEFT JOIN checked c ON c.instrument_id = i.id
    WHERE ((i.country = 'US' AND i.cik IS NOT NULL) OR (i.country = 'IN' AND i.isin IS NOT NULL AND ${indiaReady()}))
      AND (i.coverage OR i.id IN (SELECT instrument_id FROM followed)) AND (c.at IS NULL OR c.at < ${new Date(Date.now() - REFRESH_AFTER_MS)})
    ORDER BY (i.id IN (SELECT instrument_id FROM followed)) DESC, c.at ASC NULLS FIRST, i.id LIMIT ${limit}`;
  return rows.map((r) => r.id);
}
function indiaReady(): boolean { return indiaVendorProvider.notReadyReason() === null; }

export async function embedPending(): Promise<Counts> {
  const { embedPendingChunks } = await import('@/server/filings/embeddings');
  let embedded = 0, tokens = 0;
  // Bounded so one run fits in a function's time limit; the next run continues.
  for (let round = 0; round < 10; round += 1) {
    const r = await embedPendingChunks();
    if (r.reason) return { embedded, tokens, reason: r.reason };
    if (r.embedded === 0) break;
    embedded += r.embedded;
    tokens += r.tokens;
  }
  return { embedded, tokens };
}

/** Closes work whose server died. Refunding unanswered questions belongs to the AI module. */
export async function sweepStuckRuns(now = Date.now()): Promise<Counts> {
  const before = (hours: number) => new Date(now - hours * 3_600_000);
  const { reapStaleRuns } = await import('@/server/ai');
  const runs = await reapStaleRuns();
  const [jobs, filings] = await Promise.all([
    db.jobRun.updateMany({ where: { status: 'RUNNING', startedAt: { lt: before(3) } }, data: { status: 'FAILED', error: 'Stopped without finishing', finishedAt: new Date(now) } }),
    db.filing.updateMany({ where: { status: 'FETCHING', updatedAt: { lt: before(1) } }, data: { status: 'DISCOVERED' } }),
  ]);
  return { aiRunsClosed: runs.closed, jobsClosed: jobs.count, filingsReset: filings.count };
}

/** Allowances are issued on first use each month; this records expiry, closes ended plans and checks the ledger. */
export async function monthlyGrants(): Promise<Counts> {
  const { runBillingMaintenance } = await import('@/server/billing');
  return runBillingMaintenance();
}

/** Deletes records that were kept only for a legal period, once that period has ended. */
export async function purgeExpired(): Promise<Counts> {
  const { purgeExpiredRecords } = await import('@/server/privacy');
  return purgeExpiredRecords();
}

export async function refreshFx(): Promise<Counts> {
  const { refreshFxRates } = await import('@/server/market/fx');
  return refreshFxRates();
}
