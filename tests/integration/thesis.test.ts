import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { call, closeDb } from './auth.support.ts';
import { fakeDeps, investor, mockRuntime, seedInstruments } from './ai.support.ts';
import type { MetricPoint, ThesisInput } from '@/contracts';
import { db } from '@/server/db';
import { createThesis, deleteThesis, draftThesis, getThesis, listCheckChanges, listTheses, recheckOne, updateThesis } from '@/server/thesis';
import { checkThesis, recheckForInstrument } from '@/server/thesis/recheck';
import { exportUserData } from '@/server/privacy';
import { filingService } from '@/server/filings';
import * as thesisRoute from '@/app/api/theses/[id]/route';

before(seedInstruments);
after(closeDb);

const ID = 'NSE:EXAMPLE';
const metric = (over: object = {}) => ({ kind: 'METRIC' as const, text: 'ROCE stays above 15%', metricKey: 'roce', operator: 'GTE' as const, threshold: 15, periodType: 'ANNUAL' as const, ...over });
const input = (claims: ThesisInput['claims'], title = 'Cables growth'): ThesisInput => ({ instrumentId: ID, title, summary: 'Demand is growing.', claims });
/** Market data where ROCE is whatever the test says, flat before that. */
function rocedeps(value: number, over: Parameters<typeof fakeDeps>[0] = {}) {
  const deps = fakeDeps(over);
  deps.market.getMetrics = async () => [value, 30].map((v, i): MetricPoint => ({ key: 'roce', periodType: 'ANNUAL', periodEnd: `${2026 - i}-03-31`, value: v, currency: null, status: 'OK', reason: null, formulaVersion: 'roce@1', provenance: { source: 'test', sourceUrl: null, asOf: '2026-05-01', licence: 'TEST' } }));
  return deps;
}
const news = (userId: string) => db.notification.findMany({ where: { userId, type: 'THESIS_CHANGED' }, orderBy: { createdAt: 'asc' } });

describe('theses', () => {
  it('checks on creation with sourced evidence, without a notification', async () => {
    const p = await investor();
    const t = await createThesis(p.id, input([metric(), { kind: 'TEXT', text: 'The auditor stays the same' }]), { deps: rocedeps(25) });
    assert.equal(t.status, 'INTACT');
    assert.equal(t.claims[0].status, 'HOLDS');
    assert.equal(t.claims[0].history[0].observed, 25);
    assert.equal(t.claims[0].history[0].evidence[0].type, 'fact');
    assert.equal(t.claims[1].status, 'NO_DATA');
    assert.match(t.claims[1].history[0].explanation, /needs an AI read/);
    assert.equal((await news(p.id)).length, 0);
  });
  it('saves nothing of a document that is deleted while it is being read', async () => {
    const p = await investor(), quote = 'Dearer copper made the pumps margin fall sharply.';
    const d = await db.filing.create({ data: { ownerUserId: p.id, instrumentId: ID, title: 'Pump note', type: 'OTHER', source: 'upload', licence: 'USER', status: 'INDEXED', chunks: { create: { ordinal: 0, page: 1, text: `${quote} More plain words follow.`, tokenCount: 12 } } } });
    const mock = mockRuntime([{ json: { verdict: 'CONTRADICTS', quotes: [{ passageId: 'p1', quote }], explanation: 'Copper weighed on the margin.' } }]), run = mock.runtime.run.bind(mock.runtime);
    let calls = 0;
    // The first reason has been read by then, and the second is being read.
    const runtime = { ...mock.runtime, run: async (...a: Parameters<typeof run>) => { const r = await run(...a); if ((calls += 1) === 2) await filingService.deleteUpload(p.id, d.id); return r; } } as typeof mock.runtime;
    await createThesis(p.id, input([{ kind: 'TEXT', text: 'Copper is no worry for the pumps margin' }, { kind: 'TEXT', text: 'The pumps margin does not fall with copper' }]), { deps: { ...fakeDeps({ runtime }), filings: filingService }, configured: true });
    assert.equal(calls, 2);
    const left = JSON.stringify([await db.thesisCheck.findMany({ where: { claim: { thesis: { userId: p.id } } } }), await db.aiRun.findMany({ where: { userId: p.id } })]);
    assert.doesNotMatch(left, /dearer|weighed|Pump note/i);
  });
  it('checks an amount only in the currency the company reports in', async () => {
    const p = await investor();
    const deps = fakeDeps();
    deps.market.getMetrics = async () => [{ key: 'revenue', periodType: 'ANNUAL', periodEnd: '2026-03-31', value: 1.9277e10, currency: 'USD', status: 'OK', reason: null, formulaVersion: 'x@1', provenance: { source: 'test', sourceUrl: null, asOf: '2026-05-01', licence: 'TEST' } }];
    const t = await createThesis(p.id, input([
      metric({ metricKey: 'revenue', threshold: 1.8e10, text: 'Revenue stays above $18,000 million' }), metric({ metricKey: 'revenue', threshold: 1.5e12, text: 'Revenue stays above ₹1,50,000 crore' }),
    ]), { deps });
    assert.deepEqual(t.claims.map((c) => c.status), ['HOLDS', 'NO_DATA']);
    assert.match(t.claims[0].history[0].explanation, /was \$19\.28 billion .* at least \$18 billion/);
    assert.equal(JSON.stringify(t.claims[0].history[0].evidence).includes('$19.28 billion'), true);
    assert.match(t.claims[1].history[0].explanation, /limit is in rupees, but the company reports in US dollars/);
  });
  it('notifies once per status change and never for a repeat', async () => {
    const p = await investor();
    const t = await createThesis(p.id, input([metric()]), { deps: rocedeps(25) });
    const [k1, k2, k3] = [randomUUID(), randomUUID(), randomUUID()];
    await Promise.all([1, 2, 3].map(() => recheckForInstrument(ID, k1, { deps: rocedeps(10) })));
    assert.equal((await getThesis(p.id, t.id)).status, 'BROKEN');
    const again = await recheckForInstrument(ID, k1, { deps: rocedeps(10) });
    assert.deepEqual(again, { checked: 0, changed: 0 });
    await recheckForInstrument(ID, k2, { deps: rocedeps(9) }); // still broken
    let n = await news(p.id);
    assert.equal(n.length, 1);
    assert.equal(n[0].severity, 'ACTION');
    assert.match(n[0].body, /ROCE stays above 15%/);
    await recheckForInstrument(ID, k3, { deps: rocedeps(25) });
    n = await news(p.id);
    assert.equal(n.length, 2);
    assert.equal((await getThesis(p.id, t.id)).claims[0].history.length, 4);
  });
  it('tells when a reason changed and what set it off, to its owner only', async () => {
    const p = await investor(), other = await investor();
    const t = await createThesis(p.id, input([metric(), { kind: 'TEXT', text: 'The auditor stays the same' }]), { deps: rocedeps(25) });
    const { makeFiling } = await import('../fixtures/market/factories.ts');
    const shared = await makeFiling(ID, [{ text: 'x' }], { title: 'Annual report 2026' });
    const secret = await makeFiling(ID, [{ text: 'x' }], { title: 'Private notes', ownerUserId: other.id });
    await recheckForInstrument(ID, shared.id, { deps: rocedeps(10) });
    await recheckForInstrument(ID, 'price:2026-07-01', { deps: rocedeps(9) }); // still broken, so not a change
    await recheckForInstrument(ID, 'price:2026-07-02', { deps: rocedeps(25) });
    // A check that names someone else's upload must not give its title away.
    await db.thesisCheck.create({ data: { claimId: t.claims[0].id, triggerKey: secret.id, result: 'BROKEN', explanation: 'x' } });
    const changes = (await listCheckChanges(p.id, t.id)).filter((c) => c.ordinal === 1);
    assert.deepEqual(changes.map((c) => [c.before, c.result, c.trigger.kind, c.trigger.name]), [['HOLDS', 'BROKEN', 'other', null], ['BROKEN', 'HOLDS', 'price', null], ['HOLDS', 'BROKEN', 'filing', 'Annual report 2026'], [null, 'HOLDS', 'created', null]]);
    assert.deepEqual(await listCheckChanges(other.id, t.id), []);
  });
  it('adds no history line for a price check that found nothing new', async () => {
    const p = await investor();
    const t = await createThesis(p.id, input([metric()]), { deps: rocedeps(25) });
    await recheckForInstrument(ID, `price:${randomUUID()}`, { deps: rocedeps(25) });
    assert.equal((await getThesis(p.id, t.id)).claims[0].history.length, 1);
  });
  it('keeps the history of reasons that did not change', async () => {
    const p = await investor();
    const t = await createThesis(p.id, input([metric(), metric({ text: 'ROCE stays above 10%', threshold: 10 })]), { deps: rocedeps(25) });
    const u = await updateThesis(p.id, t.id, { claims: [metric({ text: 'ROCE stays above 10%', threshold: 10 }), metric({ text: 'ROCE stays above 40%', threshold: 40 })] }, { deps: rocedeps(25) });
    assert.equal(u.claims[0].id, t.claims[1].id);
    assert.equal(u.claims[0].history.length, 2);
    assert.equal(u.claims[1].status, 'BROKEN');
    assert.equal(u.status, 'BROKEN');
  });
  it('holds the plan limit when saves arrive together, and archiving frees a slot', async () => {
    const p = await investor();
    const results = await Promise.allSettled([1, 2, 3, 4].map(() => createThesis(p.id, input([metric()]), { deps: rocedeps(25) })));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 2);
    const [first] = await listTheses(p.id);
    await updateThesis(p.id, first.id, { archived: true });
    await createThesis(p.id, input([metric()]), { deps: rocedeps(25) });
    await assert.rejects(updateThesis(p.id, first.id, { archived: false }), { code: 'PLAN_LIMIT' });
  });
  it('does not count a thesis with nothing to check, but caps them, and counts it once it can be checked', async () => {
    const p = await investor();
    const words = { kind: 'TEXT' as const, text: 'The founders stay in charge' };
    const none = fakeDeps();
    none.market.getMetrics = async () => [];
    const [draft] = [await createThesis(p.id, input([words]), { deps: none }), await createThesis(p.id, input([words, metric()]), { deps: none })];
    assert.equal(draft.status, 'DRAFT');
    for (let i = 0; i < 2; i += 1) assert.equal((await createThesis(p.id, input([metric()]), { deps: rocedeps(25) })).status, 'INTACT');
    await assert.rejects(createThesis(p.id, input([metric()]), { deps: rocedeps(25) }), { code: 'PLAN_LIMIT' });
    // Adding a number to an unchecked one is the same as starting one more.
    await assert.rejects(updateThesis(p.id, draft.id, { claims: [metric()] }, { deps: rocedeps(25) }), { code: 'PLAN_LIMIT' });
    assert.equal((await getThesis(p.id, draft.id)).claims[0].text, words.text);
    await createThesis(p.id, input([words]), { deps: none });
    await assert.rejects(createThesis(p.id, input([words]), { deps: none }), /cannot be checked yet/);
  });
  it('keeps quiet about what the person sees, and tells them about every later change', async () => {
    const p = await investor();
    const lower = metric({ text: 'ROCE stays above 5%', threshold: 5 });
    const t = await createThesis(p.id, input([metric(), lower]), { deps: rocedeps(12) });
    assert.equal(t.status, 'BROKEN');
    assert.equal((await updateThesis(p.id, t.id, { claims: [metric({ text: 'ROCE stays above 14%', threshold: 14 }), lower] }, { deps: rocedeps(12) })).status, 'BROKEN');
    assert.equal((await news(p.id)).length, 0);
    await recheckForInstrument(ID, randomUUID(), { deps: rocedeps(12) }); // nothing new
    assert.equal((await news(p.id)).length, 0);
    await recheckForInstrument(ID, randomUUID(), { deps: rocedeps(3) }); // the second reason breaks too
    const [n] = await news(p.id);
    assert.match(`${n.title} ${n.body}`, /no longer holds.*ROCE stays above 5%/);
    await recheckForInstrument(ID, randomUUID(), { deps: rocedeps(30) });
    assert.equal((await news(p.id)).length, 2);
  });
  it('tells the person when a waiting thesis is checked for the first time', async () => {
    const p = await investor();
    const none = fakeDeps();
    none.market.getMetrics = async () => [];
    const t = await createThesis(p.id, input([metric()]), { deps: none });
    assert.equal(t.status, 'DRAFT');
    await recheckForInstrument(ID, randomUUID(), { deps: rocedeps(30) });
    assert.match((await news(p.id))[0].title, /checked for the first time, and your reasons hold/);
  });
  it('reorders, edits and archives without losing history', async () => {
    const p = await investor();
    const c = [10, 11, 12].map((n) => metric({ text: `ROCE stays above ${n}%`, threshold: n }));
    const t = await createThesis(p.id, input(c), { deps: rocedeps(25) });
    assert.deepEqual((await getThesis(p.id, t.id)).claims.map((x) => [x.id, x.text, x.status]), t.claims.map((x) => [x.id, x.text, x.status]));
    const u = await updateThesis(p.id, t.id, { claims: [c[2], c[0], c[1]] }, { deps: rocedeps(25) });
    assert.deepEqual(u.claims.map((x) => x.id), [t.claims[2].id, t.claims[0].id, t.claims[1].id]);
    assert.ok(u.claims.every((x) => x.history.length === 2));
    assert.equal((await updateThesis(p.id, t.id, { archived: true })).status, 'ARCHIVED');
    assert.equal((await updateThesis(p.id, t.id, { archived: false }, { deps: rocedeps(9) })).status, 'BROKEN');
  });
  it('rejects a measure that does not apply and keeps people apart', async () => {
    const [a, b] = [await investor(), await investor()];
    await assert.rejects(createThesis(a.id, { ...input([metric()]), instrumentId: 'NSE:EXBANK' }), /does not apply/);
    const t = await createThesis(a.id, input([metric()]), { deps: rocedeps(25) });
    for (const run of [() => getThesis(b.id, t.id), () => updateThesis(b.id, t.id, { title: 'Mine now' }), () => deleteThesis(b.id, t.id), () => recheckOne(b.id, t.id)]) await assert.rejects(run(), { code: 'NOT_FOUND' });
    assert.equal((await call(thesisRoute.GET, b.browser.request('/x'), { id: t.id })).status, 404);
    assert.equal((await call(thesisRoute.GET, a.browser.request('/x'), { id: t.id })).status, 200);
  });
});

describe('a changed limit', () => {
  const at = (threshold: number, over: object = {}) => metric({ text: `ROCE stays above ${threshold}%`, threshold, ...over });
  const limits = async (userId: string, id: string) => (await listCheckChanges(userId, id)).filter((c) => c.trigger.kind === 'limit').map((c) => [c.trigger.name, c.before, c.result]);
  /** Broken under 30%, with one check from a result as well as the first one. */
  async function broken() {
    const p = await investor();
    const t = await createThesis(p.id, input([at(30)]), { deps: rocedeps(31) });
    await recheckForInstrument(ID, randomUUID(), { deps: rocedeps(25) });
    await db.notification.deleteMany({ where: { userId: p.id } });
    assert.equal((await getThesis(p.id, t.id)).status, 'BROKEN');
    return { p, t, claimId: t.claims[0].id };
  }
  it('moved down: keeps the reason and its checks, and takes its status from the new check alone', async () => {
    const { p, t, claimId } = await broken();
    const u = await updateThesis(p.id, t.id, { claims: [at(20)] }, { deps: rocedeps(25) });
    assert.deepEqual([u.status, u.claims[0].id, u.claims[0].status, u.claims[0].threshold, u.claims[0].text], ['INTACT', claimId, 'HOLDS', 20, 'ROCE stays above 20%']);
    assert.deepEqual(u.claims[0].history.map((h) => [h.result, /at least (\d+)%/.exec(h.explanation)?.[1]]), [['HOLDS', '20'], ['BROKEN', '30'], ['WEAKENING', '30']]);
    assert.deepEqual(await limits(p.id, t.id), [['Limit changed from 30% to 20%', 'BROKEN', 'HOLDS']]);
    assert.equal((await news(p.id)).length, 0);
    // The next result is compared with the new status, so the old break is not announced again.
    await recheckForInstrument(ID, randomUUID(), { deps: rocedeps(25) });
    assert.equal((await news(p.id)).length, 0);
    await recheckForInstrument(ID, randomUUID(), { deps: rocedeps(15) });
    assert.equal((await news(p.id)).length, 1);
  });
  it('moved up: shows the change even when the result stays the same', async () => {
    const { p, t, claimId } = await broken();
    const u = await updateThesis(p.id, t.id, { claims: [at(35)] }, { deps: rocedeps(25) });
    assert.deepEqual([u.status, u.claims[0].id, u.claims[0].history.length], ['BROKEN', claimId, 3]);
    assert.deepEqual(await limits(p.id, t.id), [['Limit changed from 30% to 35%', 'BROKEN', 'BROKEN']]);
    assert.equal((await news(p.id)).length, 0);
  });
  it('turned round: is still the same reason; another measure is a new one', async () => {
    const { p, t, claimId } = await broken();
    const turned = await updateThesis(p.id, t.id, { claims: [at(30, { operator: 'LTE', text: 'ROCE stays below 30%' })] }, { deps: rocedeps(25) });
    assert.deepEqual([turned.claims[0].id, turned.status], [claimId, 'INTACT']);
    assert.deepEqual((await limits(p.id, t.id))[0], ['Limit changed from at least 30% to at most 30%', 'BROKEN', 'HOLDS']);
    for (const other of [at(30, { metricKey: 'roe' }), at(30, { periodType: 'QUARTER' })]) assert.notEqual((await updateThesis(p.id, t.id, { claims: [other] }, { deps: rocedeps(25) })).claims[0].id, claimId);
  });
  it('without a figure: an old break does not stay as the current status', async () => {
    const { p, t } = await broken();
    const none = fakeDeps();
    none.market.getMetrics = async () => [];
    const u = await updateThesis(p.id, t.id, { claims: [at(20)] }, { deps: none });
    assert.deepEqual([u.status, u.claims[0].status, u.claims[0].history.length], ['DRAFT', 'NO_DATA', 3]);
    assert.deepEqual(await limits(p.id, t.id), [['Limit changed from 30% to 20%', 'BROKEN', 'NO_DATA']]);
  });
  it('keeps two reasons on one measure apart, and never takes the history of one that did not change', async () => {
    const p = await investor();
    const high = at(10), low = at(90, { operator: 'LTE', text: 'ROCE stays below 90%' });
    const t = await createThesis(p.id, input([high, low]), { deps: rocedeps(25) });
    const u = await updateThesis(p.id, t.id, { claims: [at(80, { operator: 'LTE', text: 'ROCE stays below 80%' }), high, at(12)] }, { deps: rocedeps(25) });
    assert.deepEqual(u.claims.slice(0, 2).map((c) => c.id), [t.claims[1].id, t.claims[0].id]);
    assert.deepEqual(u.claims.map((c) => c.history.length), [2, 2, 1]);
  });
  it('during a running recheck: the result for the old limit is dropped and the new limit is checked for that trigger', async () => {
    const { p, t, claimId } = await broken();
    const row = await db.thesis.findUniqueOrThrow({ where: { id: t.id }, include: { claims: true, instrument: true } });
    let release = () => {}, reading = () => {};
    const gate = new Promise<void>((r) => { release = r; }), started = new Promise<void>((r) => { reading = r; });
    const slow = rocedeps(24), read = slow.market.getMetrics;
    slow.market.getMetrics = async (...args) => { reading(); await gate; return read(...args); };
    const key = randomUUID();
    const running = checkThesis(row, key, { deps: slow });
    await started;
    await updateThesis(p.id, t.id, { claims: [at(20)] }, { deps: rocedeps(25) });
    release();
    assert.deepEqual(await running, { checked: 1, changed: false });
    const after = await getThesis(p.id, t.id);
    assert.equal(after.status, 'INTACT');
    assert.deepEqual((await db.thesisCheck.findMany({ where: { claimId, triggerKey: key } })).map((c) => [c.result, c.observed, /at least 20%/.test(c.explanation)]), [['HOLDS', 24, true]]);
    assert.equal((await news(p.id)).length, 0);
    assert.deepEqual(await checkThesis({ ...row, claims: await db.thesisClaim.findMany({ where: { thesisId: t.id } }) }, key, { deps: slow }), { checked: 0, changed: false });
  });
  it('is worked out again when a check lands between reading and saving', async () => {
    const { p, t } = await broken();
    const deps = rocedeps(25), read = deps.market.getMetrics;
    let first = true;
    // New figures arrive, and are checked against the old limit, after the edit has read the old ones.
    deps.market.getMetrics = async (...args) => { const old = await read(...args); if (!first) return rocedeps(12).market.getMetrics(...args); first = false; await recheckForInstrument(ID, randomUUID(), { deps: rocedeps(12) }); return old; };
    const u = await updateThesis(p.id, t.id, { claims: [at(20)] }, { deps });
    assert.deepEqual([u.status, u.claims[0].history[0].observed], ['BROKEN', 12]);
  });
  it('sent twice, one after the other or together, changes the limit once', async () => {
    const { p, t, claimId } = await broken();
    const edit = () => updateThesis(p.id, t.id, { claims: [at(20)] }, { deps: rocedeps(25) });
    await Promise.all([edit(), edit(), edit()]);
    const last = await edit();
    assert.deepEqual([last.status, last.claims.length, last.claims[0].id, last.claims[0].status], ['INTACT', 1, claimId, 'HOLDS']);
    assert.equal((await limits(p.id, t.id)).length, 1);
    assert.equal(last.claims[0].history.filter((h) => /at least 30%/.test(h.explanation)).length, 2);
    assert.equal((await news(p.id)).length, 0);
  });
  it('leaves the old checks in the data download', async () => {
    const { p, t } = await broken();
    await updateThesis(p.id, t.id, { claims: [at(20)] }, { deps: rocedeps(25) });
    const file = JSON.stringify(await exportUserData(p.id));
    assert.equal(file.split('You expected at least 30%').length - 1, 2);
    assert.equal(file.split('You expected at least 20%').length - 1, 1);
  });
});

describe('written reasons', () => {
  const claim = { kind: 'TEXT' as const, text: 'The statutory auditor stays the same' };
  const reply = (verdict: string, quote: string, explanation = 'The auditor left early.') => mockRuntime([{ json: { verdict, quotes: [{ passageId: 'p1', quote }], explanation } }]).runtime;
  it('needs a word-for-word quote to change anything', async () => {
    const p = await investor();
    const t = await createThesis(p.id, input([claim]), { deps: fakeDeps({ runtime: reply('CONTRADICTS', 'The auditor was dismissed for fraud.') }), configured: true });
    assert.equal(t.claims[0].status, 'NO_DATA');
    const u = await recheckOne(p.id, t.id, { deps: fakeDeps({ runtime: reply('CONTRADICTS', 'The statutory auditor resigned before completing the term.') }), configured: true });
    assert.equal(u.status, 'BROKEN');
    const [h] = u.claims[0].history;
    assert.ok(h.evidence[0].type === 'passage' && h.evidence[0].quote.includes('resigned before completing'));
  });
  it('replaces an explanation that invents a number', async () => {
    const p = await investor();
    const t = await createThesis(p.id, input([claim]), { deps: fakeDeps({ runtime: reply('CONTRADICTS', 'The statutory auditor resigned before completing the term.', 'Fees of ₹45 crore were unpaid.') }), configured: true });
    assert.ok(!t.claims[0].history[0].explanation.includes('45'));
  });
  it('ignores a private upload of someone else', async () => {
    const [owner, other] = [await investor(), await investor()];
    const make = (u: string) => createThesis(u, input([metric()]), { deps: rocedeps(25) });
    const [mine, theirs] = [await make(owner.id), await make(other.id)];
    const filing = await db.filing.create({ data: { instrumentId: ID, ownerUserId: owner.id, type: 'OTHER', title: 'Mine', source: 'upload', licence: 'USER', status: 'INDEXED' } });
    await recheckForInstrument(ID, filing.id, { deps: rocedeps(25) });
    assert.equal((await getThesis(owner.id, mine.id)).claims[0].history.length, 2);
    assert.equal((await getThesis(other.id, theirs.id)).claims[0].history.length, 1);
  });
});

describe('drafts', () => {
  it('splits the user’s words when there is no AI, and saves nothing', async () => {
    const p = await investor();
    const r = await draftThesis({ userId: p.id, instrumentId: ID, text: 'ROCE stays above 20%. The Pune plant opens on time. It has low debt.' });
    assert.equal(r.method, 'RULES');
    assert.deepEqual(r.draft.claims.map((c) => c.kind), ['METRIC', 'TEXT', 'TEXT']);
    assert.equal(await db.thesis.count({ where: { userId: p.id } }), 0);
  });
  it('never keeps a number the user did not write', async () => {
    const p = await investor();
    const c = (text: string, threshold: number) => ({ kind: 'METRIC', text, metricKey: 'roce', operator: 'GTE', threshold, periodType: 'ANNUAL' });
    const { runtime } = mockRuntime([{ json: { title: 'Cables', summary: 'Growth.', claims: [c('ROCE stays above 20%', 20), c('ROCE stays high', 35), c('ROCE stays above 35%', 35)] } }]);
    const r = await draftThesis({ userId: p.id, instrumentId: ID, text: 'I like it because ROCE is above 20% and stays high.' }, { deps: fakeDeps({ runtime }), configured: true });
    assert.equal(r.method, 'AI');
    assert.deepEqual(r.draft.claims.map((x) => x.kind), ['METRIC', 'TEXT']);
    assert.equal(r.notes.length, 2);
  });
});
