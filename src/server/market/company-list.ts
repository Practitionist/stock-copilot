import 'server-only';
import { readFile } from 'node:fs/promises';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { listFileRows, mergeRows, smallListRows, type CompanyRow } from './company-rows';

/** Reads INSTRUMENT_LIST_SOURCE. Errors never repeat the address, because a private one can hold a key. */
async function readSource(source: string): Promise<string> {
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(source)) return readFile(source, 'utf8').catch(() => { throw new Error('INSTRUMENT_LIST_SOURCE names a file that cannot be read.'); });
  if (!source.startsWith('https://')) throw new Error('INSTRUMENT_LIST_SOURCE must be a file path or an https address.');
  const response = await fetch(source, { signal: AbortSignal.timeout(30_000), cache: 'no-store' }).catch(() => null);
  if (!response?.ok) throw new Error(`INSTRUMENT_LIST_SOURCE did not answer${response ? ` (status ${response.status})` : ''}.`);
  return response.text();
}

/**
 * The repository's own companies, plus the private list when there is one. A private list that cannot be read is an
 * error, not a reason to carry on quietly with fewer companies.
 */
export async function readCompanyList(source = env().INSTRUMENT_LIST_SOURCE): Promise<CompanyRow[]> {
  return source ? mergeRows(smallListRows(), listFileRows(await readSource(source))) : smallListRows();
}

/** Idempotent. Leaves sector, entity type, coverage and phase of existing rows alone. */
export async function upsertInstruments(rows: CompanyRow[]): Promise<{ total: number; changed: number }> {
  let changed = 0;
  for (let i = 0; i < rows.length; i += 2000) {
    const part = rows.slice(i, i + 2000);
    changed += await db.$executeRaw`
      INSERT INTO instruments (id, exchange, symbol, name, country, currency, isin, cik, phase, updated_at)
      SELECT id, exchange, symbol, name, country, currency, isin, cik, phase, now() FROM jsonb_to_recordset(${JSON.stringify(part)}::jsonb)
        AS t(id text, exchange text, symbol text, name text, country text, currency text, isin text, cik text, phase int)
      ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, isin = COALESCE(EXCLUDED.isin, instruments.isin), cik = COALESCE(EXCLUDED.cik, instruments.cik), updated_at = now()
      WHERE (instruments.name, instruments.isin, instruments.cik) IS DISTINCT FROM (EXCLUDED.name, COALESCE(EXCLUDED.isin, instruments.isin), COALESCE(EXCLUDED.cik, instruments.cik))`;
  }
  return { total: rows.length, changed };
}

/**
 * Coverage phase 1: our own top 500 Indian companies by market value (never described as an index).
 * It needs market values from licensed prices, so today it changes nothing and says why.
 */
export async function rankIndiaTop500(): Promise<{ ranked: number; reason: string | null }> {
  return db.$transaction(async (tx) => {
    const top = await tx.$queryRaw<{ id: string }[]>`
      SELECT i.id FROM instruments i JOIN metric_values m ON m.instrument_id = i.id
      WHERE i.country = 'IN' AND m.key = 'market_cap' AND m.is_latest AND m.period_type = 'ANNUAL' AND m.status = 'OK' AND m.inputs->>'licence' = 'COMMERCIAL'
      ORDER BY m.value DESC, i.id LIMIT 500`;
    if (top.length < 500) return { ranked: 0, reason: `Only ${top.length} Indian companies have a market value from a licensed source; 500 are needed.` };
    await tx.$executeRaw`UPDATE instruments SET phase = CASE exchange WHEN 'NSE' THEN 2 ELSE 3 END WHERE country = 'IN' AND phase = 1`;
    await tx.instrument.updateMany({ where: { id: { in: top.map((t) => t.id) } }, data: { phase: 1 } });
    return { ranked: top.length, reason: null };
  });
}
