/**
 * Long-running jobs as Vercel Workflows: each step is retried on its own and progress survives a restart.
 * Workflow functions run in a sandbox without Node, so every step loads what it needs inside its own body.
 */
import { FatalError } from 'workflow';

async function openJob(name: string): Promise<string | null> {
  'use step';
  const { startJob } = await import('./job-run');
  return startJob(name, 3 * 3_600_000);
}
async function closeJob(id: string, status: 'SUCCEEDED' | 'FAILED', counts: Record<string, number>, error: string | null): Promise<void> {
  'use step';
  const { finishJob } = await import('./job-run');
  await finishJob(id, status, counts, error);
}
async function pickCompanies(limit: number): Promise<string[]> {
  'use step';
  const { coverageTargets } = await import('./jobs');
  return coverageTargets(limit);
}
async function loadFigures(instrumentId: string): Promise<{ statementsAdded: number; newFilings: number; barsAdded: number }> {
  'use step';
  const { ingestMarketData } = await import('@/server/market/ingest');
  const result = await ingestMarketData(instrumentId);
  return { statementsAdded: result.statementsAdded, newFilings: result.newFilingIds.length, barsAdded: result.barsAdded };
}
async function documentsToRead(instrumentId: string): Promise<string[]> {
  'use step';
  const { filingsToIndex } = await import('@/server/filings/process');
  return filingsToIndex(instrumentId);
}
async function readDocument(filingId: string): Promise<boolean> {
  'use step';
  const [{ indexFiling }, { SecRefusedError }] = await Promise.all([import('@/server/filings/process'), import('@/server/market/providers/sec/client')]);
  try { return (await indexFiling(filingId)) === 'INDEXED'; } catch (e) {
    // Retrying a refusal only makes the SEC block last longer.
    if (e instanceof SecRefusedError) throw new FatalError(e.message);
    throw e;
  }
}
async function checkDependents(instrumentId: string, barsAdded: number): Promise<{ checked: number; changed: number; guidanceSaved: number; guidanceSettled: number }> {
  'use step';
  const { followUp } = await import('./follow-up');
  return followUp(instrumentId, barsAdded);
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Unknown error').slice(0, 300);

/** Companies go one at a time to stay under the SEC request limit. One failure does not stop the rest. */
export async function refreshCoverageWorkflow(limit: number) {
  'use workflow';
  const job = await openJob('refreshCoverage');
  if (!job) return { skipped: true };
  const totals = { companies: 0, failed: 0, statementsAdded: 0, newFilings: 0, documentsRead: 0, documentsFailed: 0, thesesChecked: 0, thesesChanged: 0, guidanceSaved: 0, guidanceSettled: 0 };
  let lastError: string | null = null;
  let documentsBlocked = false;
  try {
    for (const id of await pickCompanies(limit)) {
      try {
        const figures = await loadFigures(id);
        totals.companies += 1;
        totals.statementsAdded += figures.statementsAdded;
        totals.newFilings += figures.newFilings;
        if (!documentsBlocked) {
          for (const filingId of await documentsToRead(id)) {
            try { if (await readDocument(filingId)) totals.documentsRead += 1; else totals.documentsFailed += 1; } catch (e) {
              lastError = message(e);
              totals.documentsFailed += 1;
              documentsBlocked = true;
              break;
            }
          }
        }
        const after = await checkDependents(id, figures.barsAdded);
        totals.thesesChecked += after.checked;
        totals.thesesChanged += after.changed;
        totals.guidanceSaved += after.guidanceSaved;
        totals.guidanceSettled += after.guidanceSettled;
      } catch (e) { totals.failed += 1; lastError = message(e); }
    }
    await closeJob(job, totals.failed > 0 && totals.companies === 0 ? 'FAILED' : 'SUCCEEDED', totals, lastError);
  } catch (e) {
    await closeJob(job, 'FAILED', totals, message(e));
    throw e;
  }
  return totals;
}
