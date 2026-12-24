import 'server-only';
import { createHash } from 'node:crypto';
import { db } from '@/server/db';
import { log } from '@/server/lib/log';
import { secFetch, SecRefusedError } from '@/server/market/providers/sec/client';
import { visibleLicences } from '@/server/policy';
import { chunkBlocks, markSections } from './chunk';
import { htmlToBlocks } from './html';

const MAX_HTML_BYTES = 40 * 1024 * 1024;
const RETRY_AFTER_MS = 24 * 3_600_000;

export const htmlToChunks = (html: string) => chunkBlocks(markSections(htmlToBlocks(html)));

/** Fetches one shared SEC filing, splits it into passages and stores them. Safe to repeat. */
export async function indexFiling(filingId: string): Promise<'INDEXED' | 'FAILED'> {
  const filing = await db.filing.findUniqueOrThrow({ where: { id: filingId } });
  if (filing.ownerUserId || filing.source !== 'sec-edgar' || !filing.sourceUrl) throw new Error('Only shared SEC filings can be fetched');
  await db.filing.update({ where: { id: filingId }, data: { status: 'FETCHING', error: null } });
  try {
    const bytes = await secFetch(filing.sourceUrl, MAX_HTML_BYTES);
    if (!bytes) throw new Error('The document is no longer on the SEC website');
    const chunks = htmlToChunks(new TextDecoder().decode(bytes));
    if (chunks.length === 0) throw new Error('No readable text in the document');
    await db.$transaction(async (tx) => {
      await tx.documentChunk.deleteMany({ where: { filingId } });
      await tx.documentChunk.createMany({ data: chunks.map((c) => ({ filingId, ...c })) });
      await tx.filing.update({ where: { id: filingId }, data: { status: 'INDEXED', byteSize: bytes.byteLength, contentHash: createHash('sha256').update(bytes).digest('hex') } });
    }, { timeout: 60_000 });
    return 'INDEXED';
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : 'Unknown error';
    await db.filing.update({ where: { id: filingId }, data: { status: 'FAILED', error: message } });
    log.warn('filing.index_failed', { filingId, refused: error instanceof SecRefusedError });
    // Every other document would be refused too, so stop the caller instead of hammering the SEC.
    if (error instanceof SecRefusedError) throw error;
    return 'FAILED';
  }
}

/** Newest filings worth reading: two annual, four quarterly, six current reports. Failures are retried after a day. */
const WANTED = [{ type: 'ANNUAL_REPORT', take: 2 }, { type: 'QUARTERLY_REPORT', take: 4 }, { type: 'CURRENT_REPORT', take: 6 }] as const;
export async function filingsToIndex(instrumentId: string): Promise<string[]> {
  const groups = await Promise.all(WANTED.map(({ type, take }) => db.filing.findMany({
    where: { instrumentId, type, ownerUserId: null, source: 'sec-edgar', licence: { in: visibleLicences() }, NOT: { sourceUrl: { endsWith: '-index.htm' } } },
    orderBy: { filedAt: 'desc' }, take, select: { id: true, status: true, updatedAt: true },
  })));
  return groups.flat().filter((f) => f.status === 'DISCOVERED' || (f.status === 'FAILED' && Date.now() - f.updatedAt.getTime() > RETRY_AFTER_MS)).map((f) => f.id);
}
