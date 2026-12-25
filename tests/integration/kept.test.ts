import assert from 'node:assert/strict';
import { kept, nextCache } from '../fixtures/next-cache.ts';
import { after, before, beforeEach, describe, it } from 'node:test';
import { call, closeDb, signUp, type Person } from './auth.support.ts';
import { clearMarket, makeInstrument, statementItems } from '../fixtures/market/factories.ts';
import * as measuresRoute from '@/app/api/companies/[id]/measures/route';
import * as questionsRoute from '@/app/api/companies/[id]/questions/route';
import { METRICS } from '@/contracts';
import { db } from '@/server/db';
import { resetEnvForTests } from '@/server/env';
import { marketService } from '@/server/market';
import { companyFacts, keptMarket, oneReading } from '@/server/market/kept';
import { getHistory, recomputeMetrics } from '@/server/market/metrics';
import { saveStatements } from '@/server/market/statements';

/** The largest company we hold has 21 years, 20 quarters and 45 measures. */
const YEARS = 21, QUARTERS = 20;
let person: Person, big: string, none: string;
const day = (y: number, m = 12) => `${y}-${String(m).padStart(2, '0')}-28`;
before(async () => {
  await clearMarket();
  person = await signUp('kept');
  big = (await makeInstrument({ sector: 'Technology' })).id;
  none = (await makeInstrument()).id;
  const base = { basis: 'CONSOLIDATED' as const, currency: 'USD', filedAt: null, filingRef: null, source: 'fixture' };
  await saveStatements(big, 'fixture', 'PUBLIC', [
    ...Array.from({ length: YEARS }, (_, i) => ({ ...base, periodType: 'ANNUAL' as const, periodEnd: day(2005 + i), fiscalLabel: `FY${2005 + i}`, items: statementItems({ revenue: 1000 + i * 50, netIncome: 100 + i }), sourceUrl: `https://www.sec.gov/Archives/edgar/data/320193/000032019320000096/a-long-file-name-${i}.htm` })),
    ...Array.from({ length: QUARTERS }, (_, i) => ({ ...base, periodType: 'QUARTER' as const, periodEnd: day(2021 + Math.floor(i / 4), 3 * (i % 4) + 3), fiscalLabel: `Q${(i % 4) + 1}`, items: statementItems({ revenue: 250 + i }), sourceUrl: `https://www.sec.gov/q${i}.htm` })),
  ]);
  await recomputeMetrics(big);
});
beforeEach(() => nextCache(false));
after(closeDb);

describe('a company kept for every reader', () => {
  it('is exactly what the database says, also after being kept as text', async () => {
    const keys = METRICS.map((m) => m.key).slice(0, 12);
    const order = <T extends { key: string; periodType: string; periodEnd: string }>(points: T[]) => [...points].sort((a, b) => `${a.key}${a.periodType}${a.periodEnd}`.localeCompare(`${b.key}${b.periodType}${b.periodEnd}`));
    for (const cached of [false, true]) {
      if (cached) { nextCache(true); await companyFacts(big); }
      assert.deepEqual(await keptMarket.getCompany(big), JSON.parse(JSON.stringify(await marketService.getCompany(big))));
      assert.deepEqual(await keptMarket.getRedFlags(big), await marketService.getRedFlags(big));
      for (const [k, opts] of [[undefined, {}], [keys, {}], [keys, { periodType: 'QUARTER' as const, limit: 3 }], [keys, { limit: 20 }]] as const) assert.deepEqual(order(await keptMarket.getMetrics(big, k && [...k], opts)), order(await marketService.getMetrics(big, k && [...k], opts)));
      for (const opts of [{}, { periodType: 'QUARTER' as const, limit: 20 }, { limit: 20 }]) assert.deepEqual(await keptMarket.getStatementLines(big, opts), await marketService.getStatementLines(big, opts));
      for (const types of [undefined, ['ANNUAL' as const], ['QUARTER' as const]]) {
        const [mine, [plain]] = [await keptMarket.getHistory([big, 'NSE:NOPE'], keys, types), await getHistory([big], keys, types)];
        assert.equal(mine.length, 1);
        assert.deepEqual(order(mine[0].points), order(plain.points));
        assert.ok(plain.points.length > 0);
      }
    }
  });
  it('is read once, however many ask at the same time, and not again', async () => {
    nextCache(true);
    await Promise.all([keptMarket.getCompany(big), keptMarket.getRedFlags(big), keptMarket.getStatementLines(big), keptMarket.getHistory([big], ['revenue'])]);
    assert.equal(kept.size, 1);
    // Behind its back, the row is gone. What is kept still answers.
    await db.instrument.update({ where: { id: big }, data: { name: 'Another name' } });
    assert.notEqual((await keptMarket.getCompany(big))!.instrument.name, 'Another name');
  });
  it('gives one answer one reading: flags and the figures cited for them never come from two loads', async () => {
    nextCache(true);
    const reading = oneReading();
    const flags = await reading.getRedFlags(big);
    const figure = async (m: Pick<typeof reading, 'getMetrics'>) => (await m.getMetrics(big, ['revenue'], { periodType: 'ANNUAL', limit: 1 }))[0].value;
    const before = await figure(reading);
    // New accounts arrive, and what was kept ends, while the answer is being written.
    await db.metricValue.updateMany({ where: { instrumentId: big, key: 'revenue' }, data: { value: 1 } });
    kept.clear();
    assert.deepEqual([await figure(reading), await reading.getRedFlags(big)], [before, flags]);
    assert.equal(await figure(oneReading()), 1);
    await recomputeMetrics(big);
  });
  it('fits in what Next keeps, which is 2 MB, and has no reader in it', async () => {
    nextCache(true);
    await companyFacts(big);
    const [text] = kept.values();
    assert.ok(text.length > 100_000 && text.length < 1_500_000, String(text.length));
    assert.ok(!text.includes(person.id) && !text.includes('"USER"'));
  });
  it('is not kept without figures, so they show as soon as they are loaded', async () => {
    nextCache(true);
    assert.equal((await keptMarket.getCompany(none))!.instrument.coverage, false);
    assert.equal(await keptMarket.getCompany('NSE:NOPE'), null);
    assert.equal(kept.size, 0);
    await db.instrument.update({ where: { id: none }, data: { coverage: true } });
    assert.equal((await keptMarket.getCompany(none))!.instrument.coverage, true);
  });
  it('is kept apart for each set of licences', async () => {
    nextCache(true);
    await companyFacts(big);
    process.env = { ...process.env, NODE_ENV: 'production' }; resetEnvForTests();
    try { await companyFacts(big); } finally { process.env = { ...process.env, NODE_ENV: 'test' }; resetEnvForTests(); }
    assert.equal(kept.size, 2);
  });
});

describe('what a browser is sent about a company', () => {
  const sent = async (route: { GET: typeof measuresRoute.GET }, id = big) => { const r = await call(route.GET as never, person.browser.request('/x'), { id }); return { status: r.status, bytes: Buffer.byteLength(JSON.stringify(r.body)), body: r.body }; };
  it('is small: measures to build a reason on, or a few questions', async () => {
    const [measures, questions] = [await sent(measuresRoute, encodeURIComponent(big)), await sent(questionsRoute as never)];
    assert.deepEqual([measures.status, questions.status], [200, 200]);
    assert.ok((measures.body.measures as unknown[]).length > 20 && measures.bytes < 250_000, String(measures.bytes));
    assert.ok((questions.body.questions as unknown[]).length > 0 && questions.bytes < 2_000, String(questions.bytes));
    assert.equal((await sent(measuresRoute, 'NSE:NOPE')).status, 404);
  });
  it('needs a session', async () => {
    for (const { GET } of [measuresRoute, questionsRoute]) assert.equal((await call(GET as never, new Request('http://localhost:3000/x'), { id: big })).status, 401);
  });
});
