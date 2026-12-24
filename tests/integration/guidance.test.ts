import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { closeDb } from './auth.support.ts';
import { fakeDeps, investor, mockRuntime, seedInstruments } from './ai.support.ts';
import { db } from '@/server/db';
import { extractGuidance, listGuidance, resolveGuidance, verifiedTarget } from '@/server/guidance';
import { extractGuidanceBacklog } from '@/server/jobs/follow-up';

before(async () => { await seedInstruments(); await db.guidanceItem.deleteMany({ where: { instrumentId: 'NSE:EXAMPLE' } }); });
after(closeDb);
const ID = 'NSE:EXAMPLE';
const filing = (ownerUserId: string | null = null) => db.filing.create({ data: { instrumentId: ID, ownerUserId, type: 'ANNUAL_REPORT', title: 'Report', source: 'test-fixture', licence: 'TEST', status: 'INDEXED' } });
const item = (over: object) => ({ passageId: 'p1', quote: 'We expect capex of ₹300 crore in FY27 for the Pune plant.', topic: 'Capex', targetPeriod: 'FY27', metricKey: null, targetLow: null, targetHigh: null, ...over });
/** The fixture report's text, whichever row id the filing got. */
function deps(items: object[]) {
  const mock = mockRuntime([{ json: { items } }]);
  const d = fakeDeps({ runtime: mock.runtime });
  const chunks = d.filings.getChunks;
  d.filings.getChunks = () => chunks('ar26', null);
  return { deps: d, mock };
}

describe('guidance', () => {
  it('keeps only quotes that are really in the filing, and reads a filing once', async () => {
    const f = await filing();
    const { deps: d, mock } = deps([item({}), item({ quote: 'We expect margins of 25% by FY28 across all plants.' }), item({ quote: 'Revenue grew on higher volumes in the cables segment.' })]);
    const r = await extractGuidance(f.id, { deps: d, configured: true });
    assert.deepEqual(r, { status: 'done', complete: true, found: 3, saved: 1, dropped: 2 });
    const saved = await db.guidanceItem.findFirstOrThrow({ where: { filingId: f.id } });
    assert.equal(saved.dueDate?.toISOString().slice(0, 10), '2027-03-31');
    assert.deepEqual(await extractGuidance(f.id, { deps: d, configured: true }), { status: 'skipped', reason: 'already_done' });
    assert.equal(mock.primary.calls(), 1);
  });
  it('never reads a private upload and does nothing without a key', async () => {
    const p = await investor();
    assert.deepEqual(await extractGuidance((await filing(p.id)).id, { deps: deps([]).deps, configured: true }), { status: 'skipped', reason: 'private_upload' });
    assert.deepEqual(await extractGuidance((await filing()).id, { deps: deps([]).deps }), { status: 'skipped', reason: 'not_configured' });
  });
  it('drops target numbers that are not in the quote', async () => {
    const f = await filing();
    await extractGuidance(f.id, { configured: true, deps: deps([item({ metricKey: 'roce', targetLow: 25 })]).deps });
    assert.equal((await db.guidanceItem.findFirstOrThrow({ where: { filingId: f.id } })).metricKey, null);
  });
  it('settles a promise once and tells followers once', async () => {
    const p = await investor();
    await db.watchlist.create({ data: { userId: p.id, name: 'Main', items: { create: { instrumentId: ID } } } });
    const f = await filing();
    const g = await db.guidanceItem.create({ data: { instrumentId: ID, filingId: f.id, chunkId: 'c', topic: 'Returns', quote: 'We target ROCE of 25% in FY26.', metricKey: 'roce', targetLow: 25, targetPeriod: 'FY26', dueDate: new Date('2026-03-31') } });
    const today = new Date('2026-06-01');
    await Promise.all([resolveGuidance(ID, { deps: fakeDeps(), today }), resolveGuidance(ID, { deps: fakeDeps(), today })]);
    await resolveGuidance(ID, { deps: fakeDeps(), today });
    const view = (await listGuidance(ID)).find((x) => x.id === g.id);
    assert.equal(view?.status, 'MISSED');
    assert.match(view?.explanation ?? '', /21\.4%.*25%/);
    assert.equal(await db.notification.count({ where: { userId: p.id, type: 'GUIDANCE_RESOLVED', dedupeKey: `guidance:${g.id}` } }), 1);
  });
  it('does not judge a quarter by the full year', async () => {
    const f = await filing();
    const g = await db.guidanceItem.create({ data: { instrumentId: ID, filingId: f.id, chunkId: 'c', topic: 'Revenue', quote: 'We expect revenue for the quarter ending March 31, 2026 of ₹1,200 crore to ₹1,300 crore.', metricKey: 'revenue', targetLow: 1.2e10, targetHigh: 1.3e10, targetPeriod: 'quarter ending March 31, 2026', dueDate: new Date('2026-03-31') } });
    await resolveGuidance(ID, { deps: fakeDeps(), today: new Date('2026-06-01') });
    assert.equal((await db.guidanceItem.findUniqueOrThrow({ where: { id: g.id } })).status, 'OPEN');
    await resolveGuidance(ID, { deps: fakeDeps(), today: new Date('2026-12-01') });
    assert.equal((await db.guidanceItem.findUniqueOrThrow({ where: { id: g.id } })).status, 'UNVERIFIABLE');
  });
  it('checks the unit, the currency and the name of a target', () => {
    const t = (quote: string, targetLow: number, targetHigh: number, currency: 'INR' | 'USD' = 'INR', metricKey = 'revenue') => verifiedTarget({ quote, metricKey, targetLow, targetHigh }, currency).metricKey !== null;
    assert.ok(t('Revenue of ₹1,200-1,300 crore in FY27.', 1.2e10, 1.3e10));
    assert.ok(!t('Revenue of ₹1,200-1,300 crore in FY27.', 1200, 1.3e10), 'the first number lost its unit');
    assert.ok(!t('Revenue of $1.2 billion to $1.3 billion in FY27.', 1.2e9, 1.3e9), 'dollars for a company that reports rupees');
    assert.ok(!t('Revenue of ₹1,200 crore to ₹1,300 crore in FY27.', 1.2e10, 1.3e10, 'USD'));
    assert.ok(!t('Capex of ₹1,200 crore to ₹1,300 crore in FY27.', 1.2e10, 1.3e10), 'the quote is about something else');
    assert.ok(t('Operating margin of 18-20% in FY27.', 18, 20, 'INR', 'operating_margin'));
  });
  it('loses nothing when the job is stopped half way, and the backlog finishes it', async () => {
    await db.filing.updateMany({ where: { instrumentId: ID }, data: { filedAt: null } });
    const f = await db.filing.create({ data: { instrumentId: ID, type: 'ANNUAL_REPORT', title: 'Long', source: 'test-fixture', licence: 'TEST', status: 'INDEXED', filedAt: new Date() } });
    const quote = (i: number) => `We expect capex of ₹${300 + i} crore in FY27 for plant ${i}.`;
    await db.documentChunk.createMany({ data: Array.from({ length: 12 }, (_, i) => ({ filingId: f.id, ordinal: i, text: quote(i), tokenCount: 20 })) });
    const base = (await fakeDeps().filings.getChunks('ar26', null))[0];
    const long = (runtime: ReturnType<typeof mockRuntime>['runtime']) => { const d = fakeDeps({ runtime }); d.filings.getChunks = async () => Array.from({ length: 12 }, (_, i) => ({ ...base, chunkId: `x${i}`, text: quote(i) })); return d; };
    const reader = () => mockRuntime((_c, prompt) => ({ json: { items: [item({ quote: quote(prompt.includes('plant 0.') ? 0 : 6) })] } }));
    const first = reader();
    let n = 0;
    await assert.rejects(extractGuidance(f.id, { configured: true, deps: long({ run: async (r) => { n += 1; if (n === 2) throw new Error('server stopped'); return first.runtime.run(r); } }) }));
    assert.equal(await db.guidanceItem.count({ where: { filingId: f.id } }), 1, 'the first batch was stored before the stop');
    // A call that finished without its save must not count as done.
    await db.aiRun.create({ data: { kind: 'GUIDANCE_EXTRACT', status: 'SUCCEEDED', input: { filingId: f.id, batch: 1, batches: 2 } } });
    const listed = async () => { const before = await db.aiRun.count({ where: { kind: 'GUIDANCE_EXTRACT' } }); const r = await extractGuidanceBacklog(); return { r, before }; };
    assert.equal((await listed()).r.reason, 'not_configured', 'the backlog still offers this filing');
    const second = reader();
    const r = await extractGuidance(f.id, { configured: true, deps: long(second.runtime) });
    assert.ok(r.status === 'done' && r.complete && r.saved === 1);
    assert.equal(second.primary.calls(), 1);
    assert.equal(await db.guidanceItem.count({ where: { filingId: f.id } }), 2);
  });
  it('starts no new batch after its time is up', async () => {
    const f = await filing();
    const { deps: d, mock } = deps([item({})]);
    assert.deepEqual(await extractGuidance(f.id, { deps: d, configured: true, deadline: Date.now() - 1 }), { status: 'skipped', reason: 'out_of_time' });
    assert.equal(mock.primary.calls(), 0);
  });
});
