import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { makeFiling, makeInstrument, makeMetric } from '../fixtures/market/factories.ts';
import { call, closeDb, signUp, type Person } from './auth.support.ts';
import { db } from '@/server/db';
import { createPortfolio, deletePortfolio, removeHolding } from '@/server/portfolio';
import { rememberShown, whatsNew, type CompanyNews } from '@/server/whats-new';
import * as seenRoute from '@/app/api/whats-new/seen/route';

before(async () => { await db.$queryRaw`SELECT 1`; });
after(closeDb);

const HOUR = 3_600_000, T0 = new Date('2026-12-26T06:00:00Z'), later = (hours: number) => new Date(T0.getTime() + hours * HOUR);
async function company(over: Parameters<typeof makeInstrument>[0] = {}) {
  const i = await makeInstrument({ coverage: true, country: 'IN', ...over });
  await makeMetric(i.id, 'roe', 20, { periodEnd: '2024-03-31', isLatest: false }); await makeMetric(i.id, 'roe', 12, { periodEnd: '2025-03-31' });
  return i;
}
const own = async (p: Person, ...ids: string[]) => { const { id } = await createPortfolio(p.id, `P${ids.length}${Date.now()}`); await db.holding.createMany({ data: ids.map((instrumentId) => ({ portfolioId: id, instrumentId, quantity: 1, avgCost: 1 })) }); return id; };
const look = async (p: Person, at: Date) => { const news = await whatsNew(p.id, at); await rememberShown(p.id, news.companies.map((c) => ({ id: c.instrument.id, state: c.state })), at); return news; };
const kinds = (c?: CompanyNews) => c?.items.map((i) => i.kind);

describe('what is new since the last look', () => {
  it('shows the newest year first, keeps it through a reload, and then only what came after', async () => {
    const p = await signUp(), i = await company();
    await own(p, i.id);
    const first = await look(p, T0);
    assert.deepEqual([first.since, kinds(first.companies[0])], [null, ['year']]);
    const reload = await look(p, later(1));
    assert.deepEqual([reload.since, kinds(reload.companies[0])], [null, ['year']], 'a reload is the same visit');
    const quiet = await look(p, later(30));
    assert.deepEqual([quiet.since, kinds(quiet.companies[0])], [T0.toISOString(), []]);
    await makeMetric(i.id, 'roe', 16, { periodEnd: '2026-03-31' });
    const news = await look(p, later(60));
    assert.deepEqual([news.since, news.companies[0]!.items[0]!.moves!.map((m) => m.text)], [later(30).toISOString(), ['16.0%, up 4.0 points from 12.0%']]);
    assert.deepEqual(kinds((await look(p, later(61))).companies[0]), ['year']);
    assert.deepEqual(kinds((await whatsNew(p.id, later(90))).companies[0]), []);
  });
  it('does not count reading it, or a note about it, as a look', async () => {
    const p = await signUp(), i = await company();
    await own(p, i.id);
    await whatsNew(p.id, T0);
    assert.deepEqual([(await whatsNew(p.id, later(50))).since, await db.companyLook.count({ where: { userId: p.id } })], [null, 0]);
  });
  it('follows the person’s own lists, shows a company added later as new, and says of which we have no figures', async () => {
    const p = await signUp(), [b, a, w, bare] = [await company({ name: 'Beta' }), await company({ name: 'Alpha' }), await company({ name: 'Watched' }), await makeInstrument({ country: 'IN', name: 'Bare' })];
    await own(p, b.id, a.id);
    await look(p, T0);
    await db.watchlist.create({ data: { userId: p.id, name: 'W', items: { create: [{ instrumentId: w.id }, { instrumentId: a.id }, { instrumentId: bare.id }] } } });
    const { companies } = await whatsNew(p.id, later(30));
    assert.deepEqual(companies.slice(0, 2).map((c) => c.instrument.name), ['Alpha', 'Beta']);
    assert.equal(companies.length, 4);
    const of = (id: string) => companies.find((c) => c.instrument.id === id)!;
    assert.deepEqual([of(w.id).first, kinds(of(w.id)), of(a.id).first, of(bare.id).noFigures, kinds(of(bare.id))], [true, ['year'], false, true, []]);
  });
  it('tells of a reason that stopped holding with its check, and of nobody else’s', async () => {
    const [p, other] = [await signUp(), await signUp()], i = await company();
    await own(p, i.id); await own(other, i.id);
    const thesis = await db.thesis.create({ data: { userId: p.id, instrumentId: i.id, title: 'T', summary: '', status: 'INTACT', claims: { create: [{ ordinal: 0, text: 'ROE stays above 15%', kind: 'METRIC', metricKey: 'roe', operator: 'GTE', threshold: 15, status: 'HOLDS' }] } }, include: { claims: true } });
    await look(p, T0); await look(other, T0);
    await db.thesisClaim.update({ where: { id: thesis.claims[0]!.id }, data: { status: 'BROKEN', checks: { create: { triggerKey: 'x', result: 'BROKEN', explanation: 'ROE was 12%.' } } } });
    const mine = (await whatsNew(p.id, later(30))).companies[0]!.items;
    assert.deepEqual(mine.map((n) => [n.title, n.text, n.href]), [['A reason you wrote down no longer holds: “ROE stays above 15%”', 'ROE was 12%.', `/theses/${thesis.id}`]]);
    assert.deepEqual(kinds((await whatsNew(other.id, later(30))).companies[0]), []);
  });
  it('never shows another person’s upload, or a filing we may not show', async () => {
    const [p, other] = [await signUp(), await signUp()], i = await company();
    await own(p, i.id);
    await look(p, T0);
    await makeFiling(i.id, [], { ownerUserId: other.id, licence: 'USER', filedAt: new Date('2026-12-26'), title: 'Private' });
    await makeFiling(i.id, [], { licence: 'USER', filedAt: new Date('2026-12-26'), title: 'Not ours' });
    assert.deepEqual(kinds((await whatsNew(p.id, later(30))).companies[0]), []);
  });
  it('forgets a company when the last holding of it is deleted, and keeps one that is still watched', async () => {
    const p = await signUp(), [i, w] = [await company(), await company()], portfolio = await own(p, i.id, w.id);
    await db.watchlist.create({ data: { userId: p.id, name: 'W', items: { create: [{ instrumentId: w.id }] } } });
    await look(p, T0);
    const kept = async () => (await db.companyLook.findMany({ where: { userId: p.id } })).map((r) => r.instrumentId);
    const holding = await db.holding.findFirstOrThrow({ where: { portfolioId: portfolio, instrumentId: i.id } });
    await removeHolding(p.id, portfolio, holding.id);
    assert.deepEqual(await kept(), [w.id]);
    await deletePortfolio(p.id, portfolio);
    assert.deepEqual(await kept(), [w.id]);
    assert.ok(!(await whatsNew(p.id, later(1))).companies.some((c) => c.instrument.id === i.id));
  });
  it('remembers only for the person who asks, only companies they follow, and only what has the right shape', async () => {
    const [p, other] = [await signUp(), await signUp()], [i, strange] = [await company(), await company()];
    await own(p, i.id);
    const state = (await whatsNew(p.id)).companies[0]!.state, send = (who: Person, body: object) => call(seenRoute.POST, who.browser.request('/api/whats-new/seen', 'POST', body));
    assert.equal((await send(p, { companies: [{ id: i.id, state }, { id: strange.id, state }] })).status, 200);
    assert.deepEqual((await db.companyLook.findMany({ where: { userId: p.id } })).map((r) => r.instrumentId), [i.id]);
    assert.equal((await send(other, { companies: [{ id: i.id, state }] })).status, 200);
    assert.equal(await db.companyLook.count({ where: { userId: other.id } }), 0);
    assert.equal((await send(p, { companies: [{ id: i.id, state: { ...state, note: 'x' } }] })).status, 400);
  });
});
