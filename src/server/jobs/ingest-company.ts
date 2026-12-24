import 'server-only';
import { log } from '@/server/lib/log';
import { filingsToIndex, indexFiling } from '@/server/filings/process';
import { ingestMarketData } from '@/server/market/ingest';
import { SecRefusedError } from '@/server/market/providers/sec/client';
import { followUp } from './follow-up';

export interface CompanyIngestSummary { instrumentId: string; statementsAdded: number; newFilings: number; indexed: number; indexFailed: number; checked: number; changed: number; guidanceSaved: number; guidanceSettled: number; notes: string[] }

/** Everything for one company: figures, filing text, then the theses and promises that depend on them. */
export async function ingestCompany(instrumentId: string): Promise<CompanyIngestSummary> {
  const result = await ingestMarketData(instrumentId);
  const notes = [...result.skipped];
  let indexed = 0, indexFailed = 0;
  try {
    for (const id of await filingsToIndex(instrumentId)) { if ((await indexFiling(id)) === 'INDEXED') indexed += 1; else indexFailed += 1; }
  } catch (e) {
    // The figures are already stored; only the filing text is missing, and a later run retries it.
    if (!(e instanceof SecRefusedError)) throw e;
    indexFailed += 1;
    notes.push(`Filing text: ${e.message}`);
  }
  const after = await followUp(instrumentId, result.barsAdded);
  const summary = { statementsAdded: result.statementsAdded, newFilings: result.newFilingIds.length, indexed, indexFailed, ...after };
  log.info('ingest.company', { instrumentId, ...summary });
  return { instrumentId, ...summary, notes };
}
