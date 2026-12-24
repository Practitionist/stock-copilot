import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { closeDb } from './auth.support.ts';
import { clearMarket, makeInstrument, makeMetric } from '../fixtures/market/factories.ts';
import { countKept } from '@/features/screener/look';
import { screenQuerySchema, type ScreenQuery } from '@/contracts';
import { db } from '@/server/db';
import { resetEnvForTests } from '@/server/env';
import { conditionFigures, leftOutByCurrency, listSectors, runScreen, screenMatches, screenPage } from '@/server/screener';

const q = (over: object = {}): ScreenQuery => screenQuerySchema.parse(over);
const ids = async (over: object) => (await runScreen(q(over))).rows.map((r) => r.instrument.id);
before(async () => {
  await clearMarket();
  await makeInstrument({ id: 'NASDAQ:A', coverage: true, sector: 'Technology' });
  await makeInstrument({ id: 'NASDAQ:B', coverage: true, sector: 'Technology' });
  await makeInstrument({ id: 'NASDAQ:C', coverage: true, sector: 'Energy' });
  await makeInstrument({ id: 'NSE:D', coverage: true, country: 'IN', sector: 'Technology' });
  await makeInstrument({ id: 'NASDAQ:E' }); // not covered
  await makeMetric('NASDAQ:A', 'roe', 30); await makeMetric('NASDAQ:A', 'revenue', 100);
  await makeMetric('NASDAQ:A', 'roe', 99, { periodType: 'QUARTER' }); await makeMetric('NASDAQ:A', 'roe', 1, { periodEnd: '2025-03-31', isLatest: false });
  await makeMetric('NASDAQ:B', 'roe', 10); await makeMetric('NASDAQ:B', 'revenue', 900, { currency: 'EUR' });
  await makeMetric('NASDAQ:C', 'roe', null); await makeMetric('NASDAQ:C', 'revenue', 500);
  await makeMetric('NSE:D', 'roe', 25, { currency: 'INR' });
});
after(closeDb);

describe('screener', () => {
  it('filters on the latest annual value and sorts with missing values last', async () => {
    assert.deepEqual(await ids({ filters: [{ metricKey: 'roe', operator: 'GTE', value: 25 }], sort: { metricKey: 'roe', direction: 'asc' } }), ['NSE:D', 'NASDAQ:A']);
    assert.deepEqual(await ids({ filters: [{ metricKey: 'roe', operator: 'GT', value: 30 }] }), []);
    assert.deepEqual(await ids({ sort: { metricKey: 'roe', direction: 'desc' } }), ['NASDAQ:A', 'NSE:D', 'NASDAQ:B', 'NASDAQ:C']);
    assert.deepEqual(await ids({ country: 'US', sectors: ['Technology'], filters: [{ metricKey: 'roe', operator: 'LT', value: 20 }] }), ['NASDAQ:B']);
  });
  it('pages, counts, and says how many companies lack the data', async () => {
    const page = await runScreen(q({ sort: { metricKey: 'roe', direction: 'desc' }, pageSize: 5, page: 2 }));
    assert.deepEqual([page.rows, page.total, page.page], [[], 4, 2]);
    assert.equal((await runScreen(q({ filters: [{ metricKey: 'roe', operator: 'GTE', value: 0 }] }))).missingData, 1);
    assert.equal((await runScreen(q({ sectors: ['Technology'], filters: [{ metricKey: 'roe', operator: 'GTE', value: 0 }, { metricKey: 'roa', operator: 'GTE', value: 0 }] }))).missingData, 3);
    assert.equal((await runScreen(q())).missingData, 0);
  });
  it('never compares amounts in different currencies', async () => {
    await assert.rejects(runScreen(q({ filters: [{ metricKey: 'revenue', operator: 'GTE', value: 1 }] })), /Choose India or the US/);
    // B reports in euros, so its amount is not a dollar amount.
    assert.deepEqual(await ids({ country: 'US', filters: [{ metricKey: 'revenue', operator: 'GTE', value: 1 }], sort: { metricKey: 'revenue', direction: 'desc' } }), ['NASDAQ:C', 'NASDAQ:A']);
    const sorted = await runScreen(q({ country: 'US', sort: { metricKey: 'revenue', direction: 'asc' } }));
    assert.deepEqual(sorted.rows.map((r) => [r.instrument.id, r.values.revenue]), [['NASDAQ:A', 100], ['NASDAQ:C', 500], ['NASDAQ:B', null]]);
    assert.equal(sorted.missingData, 1);
    assert.match(sorted.rows[2].reasons?.revenue ?? '', /Reported in EUR, so it is not ranked against amounts in US dollars/);
    assert.equal(sorted.rows[0].reasons, undefined);
  });
  it('matches an amount in the currency of the accounts, wherever the share trades, and names who that leaves out', async () => {
    await makeInstrument({ id: 'NSE:INFX', coverage: true, country: 'IN', sector: 'Services' });
    await makeInstrument({ id: 'NSE:WIPX', coverage: true, country: 'IN', sector: 'Services' });
    await makeMetric('NSE:INFX', 'revenue', 700, { currency: 'USD' }); await makeMetric('NSE:WIPX', 'revenue', 800, { currency: 'INR' });
    const revenue = (over: object) => q({ sectors: ['Services'], filters: [{ metricKey: 'revenue', operator: 'GTE', value: 600 }], ...over });
    try {
      for (const [over, kept, left] of [[{ country: 'IN' }, 'NSE:WIPX', 'NSE:INFX'], [{ country: 'IN', currency: 'USD' }, 'NSE:INFX', 'NSE:WIPX'], [{ currency: 'USD' }, 'NSE:INFX', 'NSE:WIPX']] as const) {
        const query = revenue(over);
        const [found, matches, out, figures] = await Promise.all([runScreen(query), screenMatches(query, ['revenue']), leftOutByCurrency(query), conditionFigures(['revenue'])]);
        assert.deepEqual(found.rows.map((r) => r.instrument.id), [kept]);
        assert.equal(matches.rows[0].values.revenue, kept === 'NSE:INFX' ? 700 : 800);
        assert.deepEqual([out.total, out.companies.map((c) => c.id)], [1, [left]]);
        assert.deepEqual(countKept(figures, query, query.filters), { kept: 1, of: 2, missing: 0, otherCurrency: 1 });
      }
      assert.deepEqual(await ids({ country: 'US', filters: [{ metricKey: 'revenue', operator: 'GTE', value: 1 }], sort: { metricKey: 'revenue', direction: 'desc' } }), ['NASDAQ:C', 'NASDAQ:A']);
      assert.deepEqual((await ids({ sectors: ['Services'], filters: [{ metricKey: 'revenue', operator: 'GT', value: 0 }] })).sort(), ['NSE:INFX', 'NSE:WIPX']);
      // Who fails another condition is not left out because of the currency.
      assert.equal((await leftOutByCurrency(revenue({ country: 'IN', filters: [{ metricKey: 'revenue', operator: 'GTE', value: 600 }, { metricKey: 'roe', operator: 'GTE', value: 1 }] }))).total, 0);
    } finally { await db.instrument.deleteMany({ where: { id: { in: ['NSE:INFX', 'NSE:WIPX'] } } }); }
  });
  it('rejects anything that is not a known metric or operator, and treats text as data', async () => {
    const evil = [
      { filters: [{ metricKey: "roe' OR 1=1 --", operator: 'GTE', value: 1 }] }, { filters: [{ metricKey: 'roe', operator: '>= 0 OR', value: 1 }] },
      { filters: [{ metricKey: 'roe', operator: 'GTE', value: '1; DROP TABLE instruments' }] }, { filters: [{ metricKey: 'roe', operator: 'GTE', value: Number.NaN }] },
      { sort: { metricKey: 'roe; DROP TABLE instruments', direction: 'asc' } }, { sort: { metricKey: 'roe', direction: 'asc, (SELECT 1)' } },
    ];
    // Bypasses the route on purpose: saved screens and the copilot call the service directly.
    for (const over of evil) await assert.rejects(runScreen({ ...q(), ...over } as unknown as ScreenQuery), /not valid/, JSON.stringify(over));
    assert.deepEqual(await ids({ sectors: ["x') OR ('1'='1", "'; DELETE FROM instruments; --"] }), []);
    assert.equal(await db.instrument.count(), 5);
  });
  it('ignores fixture data in production', async () => {
    process.env = { ...process.env, NODE_ENV: 'production' }; resetEnvForTests();
    try { assert.deepEqual(await ids({ filters: [{ metricKey: 'roe', operator: 'GTE', value: 0 }] }), []); } finally { process.env = { ...process.env, NODE_ENV: 'test' }; resetEnvForTests(); }
  });
  it('lists, draws and counts the same companies as the search', async () => {
    for (const over of [{}, { country: 'US' }, { filters: [{ metricKey: 'roe', operator: 'GTE', value: 25 }] }, { filters: [{ metricKey: 'roe', operator: 'GT', value: 25 }] }, { country: 'US', sectors: ['Technology'], filters: [{ metricKey: 'revenue', operator: 'GTE', value: 1 }, { metricKey: 'roe', operator: 'LTE', value: 30 }] }]) {
      const query = q(over);
      const [found, page, matches, figures] = await Promise.all([runScreen(query), screenPage(query, ['roe']), screenMatches(query, ['roe']), conditionFigures(query.filters.map((f) => f.metricKey))]);
      const want = found.rows.map((r) => r.instrument.id);
      assert.deepEqual(page.companies.map((c) => c.instrument.id), want);
      assert.deepEqual(matches.rows.map((r) => r.id).sort(), [...want].sort());
      assert.deepEqual([page.total, matches.total], [found.total, found.total]);
      if (query.filters.length) assert.equal(countKept(figures, query, query.filters)!.kept, found.total, JSON.stringify(over));
    }
  });
  it('gives each company its history, the latest value the filters use, and no value it does not have', async () => {
    const { companies } = await screenPage(q({ country: 'US' }), ['roe', 'revenue']);
    const a = companies.find((c) => c.instrument.id === 'NASDAQ:A')!.metrics[0];
    assert.deepEqual([a.latest?.value, a.history.map((p) => p.value)], [30, [30, 1]]);
    const { rows } = await screenMatches(q({ country: 'US' }), ['roe', 'revenue']);
    assert.deepEqual(rows.map((r) => [r.id, r.sector, r.values]), [['NASDAQ:C', 'Energy', { roe: null, revenue: 500 }], ['NASDAQ:A', 'Technology', { roe: 30, revenue: 100 }], ['NASDAQ:B', 'Technology', { roe: 10, revenue: null }]]);
  });
  it('refuses to mix currencies in every view', async () => {
    const mixed = q({ filters: [{ metricKey: 'revenue', operator: 'GTE', value: 1 }] });
    await assert.rejects(screenPage(mixed, ['revenue']), /Choose India or the US/);
    await assert.rejects(screenMatches(mixed, ['revenue']), /Choose India or the US/);
  });
  it('refuses unknown measures and lists the sectors that can be filtered', async () => {
    assert.equal(screenQuerySchema.safeParse({ filters: [{ metricKey: 'nope', operator: 'GTE', value: 1 }] }).success, false);
    assert.deepEqual(await listSectors('US'), [{ sector: 'Energy', count: 1 }, { sector: 'Technology', count: 2 }]);
  });
});
