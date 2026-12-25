/**
 * Fills a database with instruments and plans. Safe to repeat.
 *   npm run db:seed
 *   npm run db:seed -- --companies NASDAQ:AAPL,NASDAQ:MSFT   also loads real filings data for these companies
 *   npm run db:seed -- --companies ... --no-text             figures only, without downloading filing text
 *   npm run db:seed -- --recorded                        loads twelve companies from recorded SEC responses, without a network
 *   npm run db:seed -- --catalogue <file.json>             plans, limits, prices and packs (or PLAN_CATALOGUE_PATH);
 *                                                         without it, a local database gets obviously fake test prices
 * Every run also loads the accounts of two Indian companies from their annual reports (providers/annual-reports/figures.json)
 * and the ratios Indian private banks print in their annual reports (providers/bank-reports/figures.json).
 * No exchange rate is seeded: we have no licensed source for one.
 */
import { parseArgs } from 'node:util';
import { db } from '@/server/db';
import { ingestMarketData } from '@/server/market/ingest';
import { filingsToIndex, indexFiling } from '@/server/filings/process';
import { readCompanyList, upsertInstruments } from '@/server/market/company-list';
import { env } from '@/server/env';
import { loadAnnualReports, loadBankReports } from '@/server/market/bank-reports';
import { seedPlans } from './seed/plans';
import { RECORDED_COMPANIES, answerFromRecordings } from './seed/recorded';

async function main() {
  const { values } = parseArgs({ options: { companies: { type: 'string' }, catalogue: { type: 'string' }, 'no-text': { type: 'boolean', default: false }, recorded: { type: 'boolean', default: false } } });
  console.log('Instruments', await upsertInstruments(await readCompanyList()));
  console.log('Plans', await seedPlans(values.catalogue ?? (process.env.PLAN_CATALOGUE_PATH || undefined)));
  if (values.recorded && values.companies) throw new Error('Use --recorded or --companies, not both');
  if (values.recorded) await answerFromRecordings(env().DATABASE_URL);
  const wanted = values.recorded ? RECORDED_COMPANIES : (values.companies ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  for (const id of wanted) {
    const r = await ingestMarketData(id);
    console.log(id, { statementsAdded: r.statementsAdded, newFilings: r.newFilingIds.length, events: r.eventsAdded, metricsAvailable: r.metricsAvailable, skipped: r.skipped });
    if (values['no-text']) continue;
    let read = 0;
    try { for (const filing of await filingsToIndex(id)) if ((await indexFiling(filing)) === 'INDEXED') read += 1; } catch (e) { console.warn(id, 'filing text not loaded:', e instanceof Error ? e.message : e); }
    console.log(id, { filingsRead: read });
    if (values.recorded && r.metricsAvailable === 0) throw new Error(`${id}: the recorded data gave no figures`);
  }
  console.log('Accounts from the companies’ own annual reports', await loadAnnualReports());
  console.log('Private sector banks, from their own annual reports', await loadBankReports());
}
main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exitCode = 1; });
