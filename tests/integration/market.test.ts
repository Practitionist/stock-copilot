import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, afterEach, before, describe, it } from 'node:test';
import { Browser, call, closeDb } from './auth.support.ts';
import { clearMarket, makeFiling, makeInstrument, makeMetric, statementItems } from '../fixtures/market/factories.ts';
import * as companyRoute from '@/app/api/companies/[id]/route';
import * as searchRoute from '@/app/api/search/route';
import { db } from '@/server/db';
import { resetEnvForTests } from '@/server/env';
import { marketService, resolveInstrument } from '@/server/market';
import { ingestMarketData } from '@/server/market/ingest';
import { recomputeMetrics } from '@/server/market/metrics';
import { registerProviderForTests, resolveProvider } from '@/server/market/providers/router';
import { setSecFetcher } from '@/server/market/providers/sec/client';
import type { MarketDataProvider, ProviderStatement } from '@/server/market/providers/types';
import { saveStatements } from '@/server/market/statements';
import { rankIndiaTop500 } from '@/server/market/company-list';

const setEnv = (values: Record<string, string | undefined>) => { for (const [k, v] of Object.entries(values)) if (v === undefined) delete process.env[k]; else process.env[k] = v; resetEnvForTests(); };
before(async () => { await clearMarket(); });
afterEach(() => { setEnv({ NODE_ENV: 'test', INDIA_VENDOR_BASE_URL: undefined, INDIA_VENDOR_API_KEY: undefined, INDIA_VENDOR_LICENCE_REF: undefined }); setSecFetcher(null); });
after(closeDb);

const statement = (over: Partial<ProviderStatement> = {}): ProviderStatement => ({ basis: 'CONSOLIDATED', periodType: 'ANNUAL', periodEnd: '2025-12-31', fiscalLabel: 'FY2025', currency: 'USD', items: statementItems(), source: 'fixture', sourceUrl: 'https://x.test/1', filedAt: '2026-02-01', filingRef: null, ...over });

describe('company search', () => {
  before(async () => {
    await makeInstrument({ id: 'NSE:HAL', name: 'Hindustan Aeronautics Limited', country: 'IN', isin: 'INE066F01020', phase: 2 });
    await makeInstrument({ id: 'NYSE:HAL', name: 'Halliburton Company', country: 'US' });
    await makeInstrument({ id: 'NSE:RELIANCE', name: 'Reliance Industries Limited', country: 'IN', isin: 'INE002A01018', phase: 2 });
    await makeInstrument({ id: 'NSE:TITAN', name: 'Titan Company Limited', country: 'IN', isin: 'INE280A01028', phase: 2 });
    await makeInstrument({ id: 'BSE:TITANBIO', name: 'Titan Biotech', country: 'IN', phase: 3 });
  });
  const ids = async (q: string, country?: 'IN' | 'US') => (await marketService.searchInstruments(q, { country })).map((r) => r.id);

  it('puts an exact symbol or ISIN first', async () => {
    assert.equal((await ids('titan'))[0], 'NSE:TITAN');
    assert.deepEqual(await ids('INE002A01018'), ['NSE:RELIANCE']);
    assert.equal((await ids('TITAN.NS'))[0], 'NSE:TITAN');
  });
  it('forgives a spelling mistake, filters by country, and treats % and _ as plain text', async () => {
    assert.ok((await ids('relianse industries')).includes('NSE:RELIANCE'));
    assert.deepEqual((await ids('HAL', 'US')).filter((i) => i.endsWith(':HAL')), ['NYSE:HAL']);
    assert.deepEqual(await ids('%'), []);
    assert.deepEqual(await ids("'; DROP TABLE instruments; --"), []);
  });
  it('ignores spaces, dots and "and", and puts a company with figures before its preference shares', async () => {
    await makeInstrument({ id: 'NYSE:JPM', name: 'JPMORGAN CHASE & CO', country: 'US', coverage: true });
    await makeInstrument({ id: 'NYSE:JPM-PC', name: 'JPMORGAN CHASE & CO', country: 'US' });
    await makeInstrument({ id: 'NSE:LT', name: 'Larsen & Toubro Limited', country: 'IN', phase: 2 });
    for (const q of ['jp morgan', 'j.p. morgan', 'jpmorgan chase and co', 'jp morgn']) assert.equal((await ids(q))[0], 'NYSE:JPM', q);
    for (const q of ['l&t', 'larsen and toubro', 'larson toubro']) assert.equal((await ids(q))[0], 'NSE:LT', q);
  });
  it('returns candidates instead of choosing when a symbol is ambiguous', async () => {
    const hal = await resolveInstrument('HAL');
    assert.equal(hal.match, null);
    assert.deepEqual(hal.candidates.map((c) => c.id).sort(), ['NSE:HAL', 'NYSE:HAL']);
    assert.equal((await resolveInstrument('NSE:HAL')).match?.id, 'NSE:HAL');
    assert.equal((await resolveInstrument('HAL', { country: 'US' })).match?.id, 'NYSE:HAL');
    assert.equal((await resolveInstrument('Titan Company Limited')).match?.id, 'NSE:TITAN');
    const rough = await resolveInstrument('titn');
    assert.equal(rough.match, null);
  });
  it('works through the public routes', async () => {
    const anon = new Browser();
    const found = await call(searchRoute.GET, anon.request('/api/search?q=titan&limit=1'));
    assert.deepEqual([found.status, (found.body.results as { id: string }[]).map((r) => r.id)], [200, ['NSE:TITAN']]);
    assert.equal((await call(searchRoute.GET, anon.request('/api/search?q='))).status, 400);
    assert.equal((await call(companyRoute.GET, anon.request('/x'), { id: 'NSE%3ATITAN' })).status, 200);
    assert.equal((await call(companyRoute.GET, anon.request('/x'), { id: 'NSE:NOPE' })).status, 404);
  });
});

describe('restated accounts', () => {
  it('keeps the first version, links it to the restated one, and is safe to repeat', async () => {
    const { id } = await makeInstrument();
    const restated = statement({ items: statementItems({ netIncome: 60 }), sourceUrl: 'https://x.test/2', filedAt: '2027-02-01' });
    assert.equal((await saveStatements(id, 'fixture', 'TEST', [statement()])).added, 1);
    assert.equal((await saveStatements(id, 'fixture', 'TEST', [statement(), restated])).added, 1);
    assert.deepEqual(await saveStatements(id, 'fixture', 'TEST', [statement(), restated]), { added: 0, corrected: 0, addedRefs: [] });
    const rows = await db.statementPeriod.findMany({ where: { instrumentId: id }, orderBy: { version: 'asc' } });
    assert.deepEqual(rows.map((r) => [r.version, (r.items as { netIncome: number }).netIncome]), [[1, 100], [2, 60]]);
    assert.equal(rows[0].supersededById, rows[1].id);
    assert.equal(rows[1].supersededById, null);

    await recomputeMetrics(id);
    const [point] = await marketService.getMetrics(id, ['net_income'], { periodType: 'ANNUAL' });
    assert.deepEqual([point.value, point.provenance?.sourceUrl], [60, 'https://x.test/2']);
    assert.ok((await marketService.getRedFlags(id)).some((f) => f.id.startsWith('restatement')));
  });
  it('corrects a row in place when only our reading of the same filing changed', async () => {
    const { id } = await makeInstrument();
    await saveStatements(id, 'fixture', 'TEST', [statement()]);
    assert.deepEqual(await saveStatements(id, 'fixture', 'TEST', [statement({ items: statementItems({ inventory: 5 }) })]), { added: 0, corrected: 1, addedRefs: [] });
    assert.equal(await db.statementPeriod.count({ where: { instrumentId: id } }), 1);
  });
  it('retires a version or a period we no longer produce, keeps the row, and brings it back if it returns', async () => {
    const { id } = await makeInstrument();
    const older = statement({ periodEnd: '2023-12-31', fiscalLabel: 'FY2023', sourceUrl: 'https://x.test/0' });
    const middle = statement({ periodEnd: '2024-12-31', fiscalLabel: 'FY2024', sourceUrl: 'https://x.test/m' });
    const misread = statement({ items: statementItems({ netIncome: 60 }), sourceUrl: 'https://x.test/2' });
    await saveStatements(id, 'fixture', 'TEST', [older, middle, statement(), misread]);
    const current = async () => (await db.statementPeriod.findMany({ where: { instrumentId: id, supersededById: null }, orderBy: { periodEnd: 'asc' } })).map((r) => [r.fiscalLabel, r.version]);
    assert.deepEqual(await current(), [['FY2023', 1], ['FY2024', 1], ['FY2025', 2]]);

    // The new mapping no longer sees a second version of FY2025, nor FY2024 at all. FY2023 is outside what it covers.
    assert.equal((await saveStatements(id, 'fixture', 'TEST', [statement({ periodEnd: '2024-06-30', fiscalLabel: 'Other', sourceUrl: 'https://x.test/o' }), statement()])).corrected, 2);
    assert.deepEqual(await current(), [['FY2023', 1], ['Other', 1], ['FY2025', 1]]);
    assert.equal(await db.statementPeriod.count({ where: { instrumentId: id } }), 5);
    await recomputeMetrics(id);
    assert.equal((await marketService.getMetrics(id, ['net_income'], { periodType: 'ANNUAL' }))[0].value, 100);
    assert.ok(!(await marketService.getRedFlags(id)).some((f) => f.id.startsWith('restatement')));

    assert.equal((await saveStatements(id, 'fixture', 'TEST', [older, middle, statement(), misread])).added, 0);
    assert.deepEqual((await current()).filter(([label]) => label !== 'Other'), [['FY2023', 1], ['FY2024', 1], ['FY2025', 2]]);
  });
  it('survives two ingests at the same time', async () => {
    const { id } = await makeInstrument();
    await Promise.all([1, 2, 3].map(() => saveStatements(id, 'fixture', 'TEST', [statement()])));
    assert.equal(await db.statementPeriod.count({ where: { instrumentId: id } }), 1);
  });
});

describe('a change of definition', () => {
  const year = (y: number, items: ProviderStatement['items'], filed = `${y + 1}-02-01`, url = `https://x.test/${y}`) => statement({ periodEnd: `${y}-12-31`, fiscalLabel: `FY${y}`, items: { ...statementItems(), ...items }, filedAt: filed, sourceUrl: url });
  it('blocks every metric that would compare across it, says why, and keeps the older values', async () => {
    const { id } = await makeInstrument({ sector: 'Technology' });
    await saveStatements(id, 'fixture', 'TEST', [
      year(2022, { revenue: 1300 }), year(2023, { revenue: 1430 }),
      year(2024, { revenue: 1100, definition: { breaks: ['revenue'], redefined: [] } }), year(2025, { revenue: 1210 }),
    ]);
    await recomputeMetrics(id);
    const growth = await marketService.getMetrics(id, ['revenue_growth_yoy', 'revenue_cagr_3y'], { periodType: 'ANNUAL' });
    const at = (key: string, y: number) => growth.find((m) => m.key === key && m.periodEnd === `${y}-12-31`)!;
    assert.deepEqual([at('revenue_growth_yoy', 2023), at('revenue_growth_yoy', 2025)].map((m) => Math.round(m.value!)), [10, 10]);
    for (const m of [at('revenue_growth_yoy', 2024), at('revenue_cagr_3y', 2025)]) assert.deepEqual([m.value, m.status, m.reason], [null, 'INSUFFICIENT_DATA', 'The company reports revenue under a different definition before FY2024, so the periods cannot be compared.']);
    assert.deepEqual((await marketService.getMetrics(id, ['revenue'], { periodType: 'ANNUAL' })).map((m) => m.value), [1210, 1100, 1430, 1300]);
    // Net margin uses one year only, so the change does not touch it.
    assert.ok((await marketService.getMetrics(id, ['net_margin'], { periodType: 'ANNUAL' })).every((m) => m.value !== null));
    const shown = (await marketService.getCompany(id))!.metrics.find((m) => m.definition.key === 'revenue_cagr_3y')!;
    assert.match(shown.latest?.reason ?? '', /different definition before FY2024/);
  });
  it('is not reported as a correction of earlier figures', async () => {
    const { id } = await makeInstrument();
    const moved = year(2025, { revenue: 700, definition: { breaks: [], redefined: ['revenue'] } }, '2027-02-01', 'https://x.test/later');
    await saveStatements(id, 'fixture', 'TEST', [year(2025, { revenue: 1000 }), moved]);
    await recomputeMetrics(id);
    assert.ok(!(await marketService.getRedFlags(id)).some((f) => f.id.startsWith('restatement')));
  });
});

describe('licences', () => {
  it('hides TEST and UNLICENSED data in production, everywhere', async () => {
    const i = await makeInstrument({ coverage: true });
    await saveStatements(i.id, 'fixture', 'TEST', [statement()]);
    await makeMetric(i.id, 'roe', 20);
    await makeMetric(i.id, 'roa', 9, { licence: 'PUBLIC' });
    await makeFiling(i.id, [{ text: 'secret fixture text' }]);
    const bar = { instrumentId: i.id, open: 1, high: 1, low: 1, close: 1, adjClose: 1, volume: BigInt(1), source: 'fixture' };
    await db.priceBar.createMany({ data: [{ ...bar, date: new Date('2026-12-01'), licence: 'UNLICENSED' }] });
    await db.fxRate.create({ data: { pair: 'USDINR', date: new Date('2026-12-01'), rate: 90, source: 'fixture', licence: 'TEST' } });
    await db.corporateEvent.create({ data: { instrumentId: i.id, type: 'OTHER', title: 'fixture', date: new Date('2026-12-01'), source: 'fixture', licence: 'TEST' } });

    const open = (await marketService.getCompany(i.id))!;
    assert.ok(open.quote && open.filings.length === 1 && open.events.length === 1);
    assert.equal((await marketService.getMetrics(i.id)).length, 2);

    setEnv({ NODE_ENV: 'production' });
    const live = (await marketService.getCompany(i.id))!;
    assert.deepEqual([live.quote, live.filings, live.events], [null, [], []]);
    assert.match(live.quoteUnavailableReason ?? '', /licensed/);
    assert.deepEqual((await marketService.getMetrics(i.id)).map((m) => m.key), ['roa']);
    assert.equal(await marketService.getFxRate('USDINR'), null);
    assert.deepEqual(await marketService.getBars(i.id, 3650), []);
  });

  it('refuses an unlicensed provider in production before any data is fetched', () => {
    const fake: MarketDataProvider = { id: 'fake', label: 'Fake feed', licence: 'UNLICENSED', notReadyReason: () => null, covers: () => true, capabilities: { bars: async () => { throw new Error('must not be called'); } } };
    const remove = registerProviderForTests(fake);
    try {
      const i = { id: 'x', exchange: 'NSE', symbol: 'X', country: 'IN', currency: 'INR', isin: 'INE280A01028', cik: null };
      assert.equal(resolveProvider('bars', i).provider?.id, 'fake');
      setEnv({ NODE_ENV: 'production' });
      const refused = resolveProvider('bars', i);
      assert.equal(refused.provider, null);
    } finally { remove(); }
  });

  it('keeps the India vendor off until it is configured and has a licence reference', () => {
    const i = { id: 'x', exchange: 'NSE', symbol: 'X', country: 'IN', currency: 'INR', isin: 'INE280A01028', cik: null };
    const reason = () => { const r = resolveProvider('statements', i); return r.provider ? r.provider.id : r.reason; };
    assert.match(reason(), /not connected/);
    setEnv({ INDIA_VENDOR_BASE_URL: 'https://vendor.test', INDIA_VENDOR_API_KEY: 'k' });
    assert.match(reason(), /no licence reference/);
    setEnv({ INDIA_VENDOR_LICENCE_REF: 'CONTRACT-1' });
    assert.equal(reason(), 'india-vendor');
    setEnv({ INDIA_VENDOR_BASE_URL: 'http://vendor.test' });
    assert.match(reason(), /https/);
  });
});

describe('prices', () => {
  it('are not combined with accounts across a split or a different currency', async () => {
    const { id } = await makeInstrument();
    await saveStatements(id, 'fixture', 'TEST', [statement({ items: statementItems({ sharesOutstanding: 10 }) })]);
    await db.priceBar.create({ data: { instrumentId: id, date: new Date('2026-03-01'), open: 50, high: 50, low: 50, close: 50, adjClose: 50, volume: BigInt(1), source: 'fixture', licence: 'TEST' } });
    const cap = async () => { await recomputeMetrics(id); return (await marketService.getMetrics(id, ['market_cap'], { periodType: 'ANNUAL' }))[0].value; };
    assert.equal(await cap(), 500);
    const split = await db.corporateEvent.create({ data: { instrumentId: id, type: 'SPLIT', title: '2 for 1', date: new Date('2026-02-01'), source: 'fixture', licence: 'TEST' } });
    assert.equal(await cap(), null);
    await db.corporateEvent.delete({ where: { id: split.id } });
    await db.statementPeriod.updateMany({ where: { instrumentId: id }, data: { currency: 'EUR' } });
    assert.equal(await cap(), null);
  });
  it('top-500 ranking does nothing without licensed market values', async () => {
    const r = await rankIndiaTop500();
    assert.equal(r.ranked, 0);
    assert.match(r.reason ?? '', /500 are needed/);
  });
});

describe('SEC ingestion, with recorded Microsoft data', () => {
  const facts = readFileSync(new URL('../fixtures/market/msft-companyfacts-excerpt.json', import.meta.url), 'utf8');
  const submissions = JSON.stringify({ name: 'MICROSOFT CORP', sic: '7372', sicDescription: 'Services-Prepackaged Software', filings: { recent: { accessionNumber: ['0001564590-18-019062'], filingDate: ['2018-08-03'], reportDate: ['2018-06-30'], form: ['10-K'], primaryDocument: ['msft-10k.htm'], items: [''] } } });

  it('stores versions, links filings, and adds nothing the second time', async () => {
    const { id } = await makeInstrument({ cik: '0000789019' });
    const seen: string[] = [];
    setSecFetcher(async (url) => { seen.push(url.href); return new Response(url.pathname.includes('companyfacts') ? facts : submissions); });
    const first = await ingestMarketData(id);
    assert.ok(first.statementsAdded > 10 && first.newFilingIds.length > 5);
    assert.ok(seen.every((u) => u.startsWith('https://data.sec.gov/')));
    const versions = await db.statementPeriod.findMany({ where: { instrumentId: id, periodType: 'ANNUAL', periodEnd: new Date('2016-06-30') }, orderBy: { version: 'asc' }, include: { filing: true } });
    assert.equal((versions[0].items as { netIncome: number }).netIncome, 16_798_000_000);
    assert.equal((versions.at(-1)!.items as { netIncome: number }).netIncome, 20_539_000_000);
    assert.equal(versions.at(-1)!.filing?.externalId, '0001564590-18-019062');
    assert.match(versions.at(-1)!.filing?.sourceUrl ?? '', /msft-10k\.htm$/);
    const instrument = await db.instrument.findUniqueOrThrow({ where: { id } });
    assert.deepEqual([instrument.coverage, instrument.sector, instrument.entityType], [true, 'Technology', 'GENERAL']);

    const again = await ingestMarketData(id);
    assert.deepEqual([again.statementsAdded, again.statementsCorrected, again.newFilingIds], [0, 0, []]);
  });
});
