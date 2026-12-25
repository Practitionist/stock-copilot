import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { closeDb, signUp, type Person } from './auth.support.ts';
import { clearMarket, makeInstrument, makeMetric } from '../fixtures/market/factories.ts';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { confirmImport, createPortfolio, deletePortfolio, getPortfolio, previewImport, removeHolding, renamePortfolio, setHolding } from '@/server/portfolio';
import { matchAll } from '@/server/portfolio/match';
import { marketService, resolveInstrument } from '@/server/market';
import { COMPARED } from '@/features/watchlists/compared';
import { applies, latestFacts } from '@/features/watchlists/facts';
import { trendOf } from '@/features/home/figures';
import type { ThesisView } from '@/contracts';
import { companyHistory } from '@/features/home/history';
import { reasonHistory } from '@/features/thesis/history';
import { thesisReasons } from '@/features/inbox/queries';
import { addToWatchlist, createWatchlist, deleteWatchlist, followCompany, listWatchlists, removeFromWatchlist, renameWatchlist } from '@/server/portfolio/watchlists';

let asha: Person, ravi: Person;
before(async () => {
  await clearMarket();
  asha = await signUp('asha'); ravi = await signUp('ravi');
  await makeInstrument({ id: 'NSE:TITAN', name: 'Titan Company Limited', country: 'IN', isin: 'INE280A01028', sector: 'Consumer goods' });
  await makeInstrument({ id: 'NASDAQ:MSFT', name: 'Microsoft', sector: 'Technology' });
  await makeInstrument({ id: 'NSE:HAL', name: 'Hindustan Aeronautics Limited', country: 'IN' });
  await makeInstrument({ id: 'NYSE:HAL', name: 'Halliburton' });
});
after(closeDb);
const rejectsWith = (code: string) => (e: unknown) => e instanceof AppError && e.code === code;

describe('CSV import', () => {
  const csv = 'Symbol,Quantity,Average price\nTITAN,10,3000\nTITAN,30,3400\nHAL,5,4000\nNOPE999,1,1\nMSFT,abc,400';
  it('previews without saving, then saves only the valid lines', async () => {
    const { rows, valid, invalid } = await previewImport(csv);
    assert.deepEqual([valid, invalid], [2, 3]);
    assert.deepEqual(rows[2].candidates.map((c) => c.id).sort(), ['NSE:HAL', 'NYSE:HAL']);
    assert.equal(await db.investorPortfolio.count({ where: { userId: asha.id } }), 0);

    assert.equal((await confirmImport(asha.id, 'Main', csv)).imported, 1);
    await confirmImport(asha.id, 'Main', csv);
    const holdings = await db.holding.findMany({ where: { portfolio: { userId: asha.id } } });
    assert.deepEqual(holdings.map((h) => [h.instrumentId, h.quantity.toNumber(), h.avgCost.toNumber()]), [['NSE:TITAN', 40, 3300]]);
  });

  it('matches a whole file the way a single search does, and suggests nothing for junk', async () => {
    const asked = [['TITAN', null], ['titan.ns', null], ['TITAN.BO', null], ['NYSE:HAL', null], ['HAL', null], ['Titan Company Limited', 'INE280A01028'], ['microsoft', null], ['INE280A01028', null], ['WRONG', 'INE280A01028']] as const;
    const match = await matchAll(asked.map(([symbol, isin]) => ({ symbol, isin })));
    for (const [symbol, isin] of asked) {
      const [all, one] = [match({ symbol, isin }), await resolveInstrument(symbol, { isin })];
      assert.deepEqual([all.match?.id, ...(one.match ? [] : all.candidates.map((c) => c.id).sort())], [one.match?.id, ...(one.match ? [] : one.candidates.map((c) => c.id).sort())], symbol);
    }
    const junk = ['asdfgh', '%', '###', 'x', '12345', ''].map((symbol) => ({ symbol, isin: null }));
    const none = await matchAll(junk);
    assert.deepEqual(junk.map((j) => none(j)), junk.map(() => ({ match: null, candidates: [] })));
    assert.deepEqual((await matchAll([{ symbol: 'MICROSFT', isin: null }]))({ symbol: 'MICROSFT', isin: null }).candidates.map((c) => c.id), ['NASDAQ:MSFT']);
  });

  it('adds a second broker’s file to the first, once, or replaces', async () => {
    const p = await signUp('brokers');
    const into = { userId: p.id, name: 'Main' };
    await confirmImport(p.id, 'Main', 'Symbol,Quantity,Average price\nTITAN,10,3000');
    const second = 'Symbol,Quantity,Average price\nTITAN,30,3400\nMSFT,1,400';
    const check = await previewImport(second, into);
    assert.deepEqual(check.held, { 'NSE:TITAN': { quantity: 10, avgCost: 3000 } });
    const now = async () => (await db.holding.findMany({ where: { portfolio: { userId: p.id } }, orderBy: { instrumentId: 'asc' } })).map((h) => [h.instrumentId, h.quantity.toNumber(), h.avgCost.toNumber()]);
    // A double click, or a retry after a slow answer, must not add the file twice.
    const results = await Promise.allSettled([1, 2].map(() => confirmImport(p.id, 'Main', second, { mode: 'add', seen: check.held })));
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    await assert.rejects(confirmImport(p.id, 'Main', second, { mode: 'add', seen: check.held }), rejectsWith('CONFLICT'));
    assert.deepEqual(await now(), [['NASDAQ:MSFT', 1, 400], ['NSE:TITAN', 40, 3300]]);
    await confirmImport(p.id, 'Main', second);
    assert.deepEqual(await now(), [['NASDAQ:MSFT', 1, 400], ['NSE:TITAN', 30, 3400]]);
  });

  it('can leave what is held alone and bring in only what is new', async () => {
    const p = await signUp('keep');
    await confirmImport(p.id, 'Main', 'Symbol,Quantity,Average price\nTITAN,40,3300');
    const file = 'Symbol,Quantity,Average price\nTITAN,10,3000\nMSFT,1,400';
    assert.equal((await confirmImport(p.id, 'Main', file, { mode: 'keep' })).imported, 1);
    const held = await db.holding.findMany({ where: { portfolio: { userId: p.id } }, orderBy: { instrumentId: 'asc' } });
    assert.deepEqual(held.map((h) => [h.instrumentId, h.quantity.toNumber(), h.avgCost.toNumber()]), [['NASDAQ:MSFT', 1, 400], ['NSE:TITAN', 40, 3300]]);
    await assert.rejects(confirmImport(p.id, 'Main', file, { mode: 'keep' }), /nothing new to import/);
  });

  it('leaves no empty portfolio behind when nothing can be imported', async () => {
    const p = await signUp('nothing');
    await assert.rejects(confirmImport(p.id, 'Ghost', 'Symbol,Quantity,Average price\nNOPE999,1,1'), rejectsWith('INVALID_INPUT'));
    assert.equal(await db.investorPortfolio.count({ where: { userId: p.id } }), 0);
  });
});

describe('one holding by hand', () => {
  it('asks before touching what is held, then adds or replaces, and can put back what was removed', async () => {
    const p = await signUp('byhand');
    const { id } = await createPortfolio(p.id, 'P');
    const lot = (quantity: number, avgCost: number) => ({ instrumentId: 'NSE:TITAN', quantity, avgCost });
    const now = async () => (await db.holding.findMany({ where: { portfolioId: id } })).map((h) => [h.quantity.toNumber(), h.avgCost.toNumber()]);
    assert.deepEqual(await setHolding(p.id, id, lot(10, 100), { ifHeld: 'ask' }), { saved: true });
    const asked = await setHolding(p.id, id, lot(10, 200), { ifHeld: 'ask' });
    assert.deepEqual(asked, { saved: false, held: { quantity: 10, avgCost: 100 } });
    assert.deepEqual(await now(), [[10, 100]]);
    const seen = { quantity: 10, avgCost: 100 };
    const twice = await Promise.allSettled([1, 2].map(() => setHolding(p.id, id, lot(10, 200), { ifHeld: 'add', seen })));
    assert.deepEqual(twice.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.deepEqual(await now(), [[20, 150]]);
    const removed = await removeHolding(p.id, id, (await db.holding.findFirstOrThrow({ where: { portfolioId: id } })).id);
    assert.deepEqual(removed, lot(20, 150));
    await setHolding(p.id, id, removed, { ifHeld: 'ask' });
    assert.deepEqual(await now(), [[20, 150]]);
  });
});

describe('ownership', () => {
  it('another person sees “not found” for every portfolio and watchlist action', async () => {
    const { id } = await createPortfolio(asha.id, 'Private');
    await setHolding(asha.id, id, { instrumentId: 'NASDAQ:MSFT', quantity: 2, avgCost: 400 });
    const holdingId = (await db.holding.findFirstOrThrow({ where: { portfolioId: id } })).id;
    const { id: list } = await createWatchlist(asha.id, 'Ideas');
    await addToWatchlist(asha.id, list, 'NSE:TITAN');

    // The screens use server actions, which pass the session's user id to these services.
    for (const attempt of [
      () => getPortfolio(ravi.id, id), () => renamePortfolio(ravi.id, id, 'Mine'), () => deletePortfolio(ravi.id, id), () => setHolding(ravi.id, id, { instrumentId: 'NSE:TITAN', quantity: 1, avgCost: 1 }), () => removeHolding(ravi.id, id, holdingId),
      () => renameWatchlist(ravi.id, list, 'Mine'), () => deleteWatchlist(ravi.id, list), () => addToWatchlist(ravi.id, list, 'NASDAQ:MSFT'), () => removeFromWatchlist(ravi.id, list, 'NSE:TITAN'),
    ]) await assert.rejects(attempt, rejectsWith('NOT_FOUND'));
    const mine = await listWatchlists(asha.id);
    assert.deepEqual(mine[0].items.map((i) => i.instrument.id), ['NSE:TITAN']);
    assert.equal(await db.holding.count({ where: { portfolioId: id } }), 1);
    await assert.rejects(createPortfolio(asha.id, 'Private'), rejectsWith('CONFLICT'));
  });
});

describe('watching a company', () => {
  it('makes one list for two quick taps and adds the company once', async () => {
    const p = await signUp('watcher');
    await Promise.all([followCompany(p.id, 'NSE:TITAN'), followCompany(p.id, 'NSE:TITAN')]);
    assert.deepEqual(await followCompany(p.id, 'NASDAQ:MSFT'), { watchlist: 'My companies' });
    assert.deepEqual((await listWatchlists(p.id)).map((w) => w.items.length), [2]);
    await assert.rejects(followCompany(p.id, 'NSE:NOPE'), rejectsWith('INVALID_INPUT'));
  });
});

describe('figures for the small charts', () => {
  it('reads yearly revenue and profit for several companies, leaving missing years empty', async () => {
    for (const [end, revenue] of [['2024-03-31', 100], ['2025-03-31', null], ['2026-03-31', 120]] as const) await makeMetric('NSE:TITAN', 'revenue', revenue, { periodEnd: end, currency: 'INR', isLatest: end === '2026-03-31' });
    const history = await companyHistory(['NSE:TITAN', 'NASDAQ:MSFT', 'NSE:NOPE']);
    assert.deepEqual([...history.keys()].sort(), ['NASDAQ:MSFT', 'NSE:TITAN']);
    const trend = trendOf(history.get('NSE:TITAN')!.metrics)!;
    assert.deepEqual([trend.currency, trend.series[0]!.values], ['INR', [100, null, 120]]);
    assert.equal(trendOf(history.get('NASDAQ:MSFT')!.metrics), null);
    assert.equal((await companyHistory([])).size, 0);
  });
  it('counts back from a company’s own latest accounts, however old they are', async () => {
    const { id } = await makeInstrument({ coverage: true });
    for (let y = 1995; y <= 2010; y += 1) for (const periodType of ['ANNUAL', 'QUARTER'] as const) await makeMetric(id, 'revenue', y, { periodEnd: `${y}-12-31`, periodType, isLatest: y === 2010 });
    assert.deepEqual(trendOf((await companyHistory([id])).get(id)!.metrics)!.series[0]!.values, [2005, 2006, 2007, 2008, 2009, 2010]);
    const claims = [{ metricKey: 'revenue' }] as ThesisView['claims'];
    const [measure] = (await reasonHistory([{ instrument: { id } as ThesisView['instrument'], claims }])).get(id)!;
    assert.deepEqual(measure.points.filter((x) => x.periodType === 'ANNUAL').map((x) => x.value).slice(0, 8), [2010, 2009, 2008, 2007, 2006, 2005, 2004, 2003]);
    assert.ok((await companyHistory([id], ['revenue'])).get(id)!.metrics[0].history.some((x) => x.periodType === 'QUARTER'));
  });
  it('counts a thesis with nothing to check yet as written, and keeps reasons to their owner', async () => {
    const p = await signUp('drafter');
    const { id } = await createPortfolio(p.id, 'Main');
    await setHolding(p.id, id, { instrumentId: 'NSE:TITAN', quantity: 1, avgCost: 1 });
    await db.thesis.create({ data: { userId: p.id, instrumentId: 'NSE:TITAN', title: 'Why', summary: '', status: 'DRAFT', claims: { create: { ordinal: 1, text: 'Good brand', kind: 'TEXT', status: 'UNCHECKED' } } } });
    assert.equal((await getPortfolio(p.id, id)).holdings[0]!.thesisStatus, 'DRAFT');
    assert.deepEqual((await thesisReasons(p.id)).map((t) => t.claims.map((c) => c.text)), [['Good brand']]);
    assert.deepEqual(await thesisReasons(ravi.id), []);
  });
});

describe('portfolio value', () => {
  it('leaves dollars out of a rupee total until a rate exists', async () => {
    const { id } = await createPortfolio(ravi.id, 'Mixed');
    for (const instrumentId of ['NSE:TITAN', 'NASDAQ:MSFT']) await setHolding(ravi.id, id, { instrumentId, quantity: 10, avgCost: 100 });
    const view = () => getPortfolio(ravi.id, id);
    assert.equal((await view()).totalBase, null);
    for (const [instrumentId, close] of [['NSE:TITAN', 200], ['NASDAQ:MSFT', 50]] as const) await db.priceBar.create({ data: { instrumentId, date: new Date('2026-12-01'), open: close, high: close, low: close, close, adjClose: close, volume: BigInt(1), source: 'fixture', licence: 'TEST' } });
    assert.deepEqual([(await view()).totalBase, (await view()).pricedCount], [2000, 1]);
    await db.fxRate.create({ data: { pair: 'USDINR', date: new Date('2026-12-01'), rate: 90, source: 'fixture', licence: 'TEST' } });
    const v = await view();
    assert.deepEqual([v.totalBase, v.fxAsOf, v.bySector[0].sector], [47000, '2026-12-01', 'Technology']);
  });
});

describe('watchlist facts', () => {
  it('shows every company the same measures, with the same quote a single lookup gives', async () => {
    await makeInstrument({ id: 'NSE:BANKX', name: 'Bank X', country: 'IN' });
    await db.instrument.update({ where: { id: 'NSE:BANKX' }, data: { entityType: 'BANK' } });
    const refs = (await Promise.all(['NASDAQ:MSFT', 'NSE:TITAN', 'NSE:BANKX'].map((id) => marketService.getInstrument(id)))).map((i) => i!);
    await db.priceBar.create({ data: { instrumentId: 'NSE:TITAN', date: new Date('2026-12-02'), open: 210, high: 210, low: 210, close: 210, adjClose: 210, volume: BigInt(1), source: 'fixture', licence: 'TEST' } });
    const facts = await latestFacts(refs);
    for (const { id } of refs) assert.deepEqual(facts.get(id)!.quote, await marketService.getQuote(id), id);
    assert.equal(Math.round(facts.get('NSE:TITAN')!.quote!.changePct!), 5);
    assert.ok(facts.get('NSE:BANKX')!.quoteReason);
    const [company, , bank] = refs;
    assert.deepEqual(COMPARED.map((k) => [applies(k, company), applies(k, bank)]), [[true, true], [true, true], [true, false]]);
  });
});
