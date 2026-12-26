/**
 * Loads the ratios Indian private banks print in their annual reports, and nothing else. Banks that are not in the company list yet are added from our own list. For a database that is in use
 * already, where the whole seed is not run. Safe to repeat: the same figures replace themselves.
 *   npm run db:bank-reports
 */
import { db } from '@/server/db';
import { addPrivateBanks, loadBankReports } from '@/server/market/bank-reports';
import { BANK_REPORTS } from '@/server/market/providers/bank-reports/figures';

async function main() {
  const added = await addPrivateBanks(), { tagged } = await loadBankReports();
  console.log(`Added to the company list: ${added.join(', ') || 'none, all were there'}`);
  console.log(`Marked as private sector banks: ${tagged}`);
  console.log(`Loaded from their own annual reports: ${BANK_REPORTS.banks.map((b) => b.name).join(', ')}`);
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e instanceof Error ? e.message : e); await db.$disconnect(); process.exitCode = 1; });
