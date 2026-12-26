import 'server-only';
import { db } from '@/server/db';
import { upsertInstruments } from './company-list';
import { smallListRows } from './company-rows';
import { recomputeMetrics } from './metrics';
import { BANK_REPORTS } from './providers/bank-reports/figures';
import { PRIVATE_SECTOR_BANKS } from './small-list';

/** Adds the private sector banks of our own list that this database lacks, and says which. Rows that are there stay as they are. */
export async function addPrivateBanks(): Promise<string[]> {
  const ids = [...PRIVATE_SECTOR_BANKS], have = new Set((await db.instrument.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((i) => i.id)), rows = smallListRows().filter((r) => ids.includes(r.id) && !have.has(r.id));
  if (rows.length) await upsertInstruments(rows);
  return rows.map((r) => r.id);
}
/** Marks the private sector banks as such, and loads the figures they print themselves. Safe to repeat, and asks no other site. */
export async function loadBankReports(): Promise<{ tagged: number; loaded: number }> {
  const { count } = await db.instrument.updateMany({ where: { id: { in: [...PRIVATE_SECTOR_BANKS] } }, data: { entityType: 'BANK', sector: 'Financials', industry: 'Private sector bank' } });
  // A test database may hold only some of the companies.
  const here = await db.instrument.findMany({ where: { id: { in: BANK_REPORTS.banks.map((b) => b.id) } }, select: { id: true } });
  for (const { id } of here) await recomputeMetrics(id);
  return { tagged: count, loaded: here.length };
}
