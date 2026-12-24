import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { isLocalDatabase, isPreviewSeed } from './plans';
import { INDIAN_FILERS } from '@/server/market/providers/sec/india';
import { setSecFetcher } from '@/server/market/providers/sec/client';

const ROOT = path.join(process.cwd(), 'tests/fixtures/sec');
/** Indian companies from their US filings, and well-known US ones from different sectors. JPM and HDFC Bank follow the lender rules. */
export const RECORDED_COMPANIES = [
  ...INDIAN_FILERS.map((f) => f.instrumentId),
  'NASDAQ:AAPL', 'NASDAQ:MSFT', 'NASDAQ:NVDA', 'NASDAQ:GOOGL', 'NASDAQ:AMZN', 'NASDAQ:COST', 'NYSE:KO', 'NYSE:JPM',
];
const indexSchema = z.object({ recordedAt: z.string(), documents: z.record(z.string(), z.string()) });

/**
 * Answers SEC requests from files recorded by scripts/record-sec-fixture.ts, so the real ingest runs offline.
 * The figures are real but frozen, so this is for local, CI and preview databases only.
 */
export async function answerFromRecordings(databaseUrl: string): Promise<void> {
  if (!isLocalDatabase(databaseUrl) && !isPreviewSeed()) throw new Error('--recorded loads frozen data and only writes to a local or preview database');
  const files = new Map<string, string>();
  for (const dir of await readdir(ROOT)) {
    const { documents } = indexSchema.parse(JSON.parse(await readFile(path.join(ROOT, dir, 'index.json'), 'utf8')));
    for (const [url, file] of Object.entries(documents)) files.set(url, path.join(ROOT, dir, file));
  }
  setSecFetcher(async (url) => {
    const file = files.get(url.href);
    return file ? new Response(await readFile(file)) : new Response(null, { status: 404 });
  });
}
