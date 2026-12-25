/**
 * Loads the ratios Indian private banks print in their annual reports, and nothing else. For a database that is in use
 * already, where the whole seed is not run. Safe to repeat: the same figures replace themselves.
 *   npm run db:bank-reports
 */
import { db } from '@/server/db';
import { loadBankReports } from '@/server/market/bank-reports';

loadBankReports().then((r) => { console.log('Private sector banks, from their own annual reports', r); return db.$disconnect(); }).catch(async (e) => { console.error(e instanceof Error ? e.message : e); await db.$disconnect(); process.exitCode = 1; });
