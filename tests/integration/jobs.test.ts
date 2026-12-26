import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, afterEach, before, describe, it } from 'node:test';
import { Browser, blockNetwork, call, closeDb, signUp } from './auth.support.ts';
import { clearMarket, makeFiling, makeInstrument, makeMetric } from '../fixtures/market/factories.ts';
import * as cronRoute from '@/app/api/cron/[job]/route';
import { db } from '@/server/db';
import { resetEnvForTests } from '@/server/env';
import { sendDigests } from '@/server/jobs/digest';
import { getAccount } from '@/server/auth/account';
import { followUp } from '@/server/jobs/follow-up';
import { runJob, startJob } from '@/server/jobs/job-run';
import { coverageTargets, sweepStuckRuns } from '@/server/jobs/jobs';

const SECRET = 'cron-secret-for-tests-0123456789';
const setSecret = (v: string | undefined) => { if (v) process.env.CRON_SECRET = v; else delete process.env.CRON_SECRET; resetEnvForTests(); };
before(async () => { await clearMarket(); await db.jobRun.deleteMany(); });
afterEach(() => { setSecret(undefined); blockNetwork(); });
after(closeDb);

describe('cron route', () => {
  const run = (job: string, authorization?: string) => call(cronRoute.GET, new Browser().request('/x', 'GET', undefined, authorization ? { authorization } : {}), { job });
  it('is closed without a secret, with a weak one, or with a wrong one', async () => {
    assert.equal((await run('embedPending', 'Bearer ')).status, 503);
    setSecret('short');
    assert.equal((await run('embedPending', 'Bearer short')).status, 503);
    setSecret(SECRET);
    for (const bad of [undefined, 'Bearer nope', SECRET, `Bearer ${SECRET}x`]) assert.equal((await run('embedPending', bad)).status, 401);
    assert.equal(await db.jobRun.count(), 0);
  });
  it('runs a known job and records it', async () => {
    setSecret(SECRET);
    const ok = await run('embedPending', `Bearer ${SECRET}`);
    assert.deepEqual([ok.status, ok.body.status], [200, 'SUCCEEDED']);
    assert.match((ok.body.counts as { reason: string }).reason, /No AI key/);
    for (const unknown of ['nope', 'constructor', '__proto__']) assert.equal((await run(unknown, `Bearer ${SECRET}`)).status, 404);
    for (const job of ['monthlyGrants', 'sweepStuckRuns', 'purgeExpired', 'extractGuidance', 'digest', 'rankIndia']) assert.equal((await run(job, `Bearer ${SECRET}`)).body.status, 'SUCCEEDED', job);
  });
  it('loads our own companies, adds a private list when there is one, and fails without repeating its address', async () => {
    setSecret(SECRET);
    const load = async (source: string) => { process.env.INSTRUMENT_LIST_SOURCE = source; resetEnvForTests(); return (await run('refreshInstruments', `Bearer ${SECRET}`)).body; };
    try {
      assert.deepEqual((await load('')).counts, { total: 58, changed: 58 });
      globalThis.fetch = (async () => Response.json({ rows: [['LISTED', 'Listed Co', 'CIK:0000000001', 'EQ', 'NYSE', 'US']] })) as typeof fetch;
      assert.deepEqual((await load('https://list.example/x?key=PRIVATEKEY')).counts, { total: 59, changed: 1 });
      globalThis.fetch = (async () => new Response('', { status: 403 })) as typeof fetch;
      for (const source of ['https://list.example/x?key=PRIVATEKEY', 'http://list.example/PRIVATEKEY', '/nowhere/PRIVATEKEY.json']) assert.equal((await load(source)).status, 'FAILED', source);
      const saved = await db.jobRun.findMany({ where: { name: 'refreshInstruments' } });
      assert.ok(saved.length === 5 && !JSON.stringify(saved).includes('PRIVATEKEY'));
      assert.equal(await db.instrument.count(), 59);
    } finally { delete process.env.INSTRUMENT_LIST_SOURCE; await clearMarket(); }
  });
  it('stores official exchange rates once and reports a failed download', async () => {
    setSecret(SECRET);
    globalThis.fetch = (async () => new Response('<table title="Historical Rates for the Indian Rupee"><tr><th>18-DEC-26</th><td> 92.3100 </td></tr></table>')) as typeof fetch;
    assert.deepEqual((await run('refreshFx', `Bearer ${SECRET}`)).body.counts, { stored: 1, newest: '2026-12-18' });
    assert.deepEqual((await run('refreshFx', `Bearer ${SECRET}`)).body.counts, { stored: 0, newest: '2026-12-18' });
    assert.equal((await db.fxRate.findFirstOrThrow()).licence, 'PUBLIC');
    globalThis.fetch = (async () => new Response('down', { status: 500 })) as typeof fetch;
    assert.equal((await run('refreshFx', `Bearer ${SECRET}`)).status, 500);
  });
});

describe('job records', () => {
  it('do not overlap, and record failures', async () => {
    assert.ok(await startJob('slow'));
    assert.equal((await runJob('slow', async () => ({}))).status, 'SKIPPED');
    const failed = await runJob('breaks', async () => { throw new Error('boom'); });
    assert.equal(failed.status, 'FAILED');
    assert.match((await db.jobRun.findUniqueOrThrow({ where: { id: failed.jobRunId! } })).error ?? '', /boom/);
  });
  it('closes abandoned work', async () => {
    const old = new Date(Date.now() - 5 * 3_600_000);
    const job = await db.jobRun.create({ data: { name: 'lost', startedAt: old } });
    const { id } = await makeInstrument();
    const filing = await makeFiling(id, []);
    await db.$executeRaw`UPDATE filings SET status = 'FETCHING', updated_at = ${old} WHERE id = ${filing.id}`;
    const counts = await sweepStuckRuns();
    assert.ok(Number(counts.jobsClosed) >= 1 && Number(counts.filingsReset) >= 1);
    assert.equal((await db.jobRun.findUniqueOrThrow({ where: { id: job.id } })).status, 'FAILED');
  });
});

describe('coverage', () => {
  it('refreshes followed companies first and never loads companies nobody follows', async () => {
    const p = await signUp();
    const [followed, covered, fresh, ignored, india] = [await makeInstrument({ cik: '1' }), await makeInstrument({ cik: '2', coverage: true }), await makeInstrument({ cik: '3', coverage: true }), await makeInstrument({ cik: '4' }), await makeInstrument({ country: 'IN', isin: 'INE280A01028', coverage: true })];
    await db.watchlist.create({ data: { userId: p.id, name: 'W', items: { create: [{ instrumentId: followed.id }] } } });
    await makeMetric(fresh.id, 'roe', 1);
    const targets = await coverageTargets();
    assert.equal(targets[0], followed.id);
    assert.ok(targets.includes(covered.id));
    for (const i of [fresh, ignored, india]) assert.ok(!targets.includes(i.id));
  });
});

describe('after new data', () => {
  it('rechecks theses once per piece of news and tells the owner when one breaks', async () => {
    const p = await signUp();
    const i = await makeInstrument({ coverage: true });
    const thesis = await db.thesis.create({ data: { userId: p.id, instrumentId: i.id, title: 'High returns', summary: '', status: 'INTACT', claims: { create: [{ ordinal: 0, text: 'ROE stays above 15%', kind: 'METRIC', metricKey: 'roe', operator: 'GTE', threshold: 15, periodType: 'ANNUAL', status: 'HOLDS' }] } } });
    await makeMetric(i.id, 'roe', 8);
    await db.statementPeriod.create({ data: { instrumentId: i.id, basis: 'CONSOLIDATED', periodType: 'ANNUAL', periodEnd: new Date('2026-03-31'), fiscalLabel: 'FY2026', currency: 'USD', items: {}, source: 'fixture', licence: 'TEST' } });
    const first = await followUp(i.id, 0);
    assert.deepEqual([first.checked, first.changed], [1, 1]);
    assert.equal((await followUp(i.id, 0)).checked, 0);
    assert.equal((await db.thesis.findUniqueOrThrow({ where: { id: thesis.id } })).status, 'BROKEN');
    assert.equal(await db.notification.count({ where: { userId: p.id, type: 'THESIS_CHANGED' } }), 1);
  });
  it('sends one note a week that something is new, only to people with news who chose it, and never the same news twice', async () => {
    const [reader, quiet, optedOut, never] = [await signUp(), await signUp(), await signUp(), await signUp()];
    const [i, silent] = [await makeInstrument(), await makeInstrument()];
    await makeFiling(i.id, [], { filedAt: new Date('2026-12-22') });
    await makeFiling(i.id, [], { filedAt: new Date('2026-12-22'), ownerUserId: quiet.id, licence: 'USER' });
    for (const [p, id] of [[reader, i.id], [quiet, silent.id], [optedOut, i.id], [never, i.id]] as const) await db.watchlist.create({ data: { userId: p.id, name: 'W', items: { create: [{ instrumentId: id }] } } });
    for (const [p, digest] of [[reader, true], [quiet, true], [optedOut, false]] as const) await db.userPreference.upsert({ where: { userId: p.id }, create: { userId: p.id, digest }, update: { digest } });
    const now = new Date('2026-12-24T06:00:00Z');
    await sendDigests(now); await sendDigests(now);
    const notes = await db.notification.findMany({ where: { type: 'DIGEST', userId: { in: [reader.id, quiet.id, optedOut.id, never.id] } } });
    assert.deepEqual(notes.map((n) => [n.userId, n.body, n.href]), [[reader.id, 'See how the newest year of 1 company you follow compares with the one before.', '/portfolio/whats-new']]);
    // Being told is not having looked, and next week there is nothing to add.
    assert.equal(await db.companyLook.count({ where: { userId: reader.id } }), 0);
    await sendDigests(new Date('2026-12-31T06:00:00Z'));
    assert.equal(await db.notification.count({ where: { type: 'DIGEST', userId: reader.id } }), 1);
    await makeFiling(i.id, [], { filedAt: new Date('2027-01-05'), title: 'Second' });
    await sendDigests(new Date('2027-01-07T06:00:00Z'));
    assert.equal(await db.notification.count({ where: { type: 'DIGEST', userId: reader.id } }), 2);
  });
  it('leaves the digest off until it is chosen, and switches it off for those who never saved their preferences', async () => {
    const [fresh, never, saved] = [await signUp(), await signUp(), await signUp()];
    assert.equal((await getAccount(fresh.id)).preferences.digest, false);
    const setUp = new Date('2026-12-01T00:00:00Z'), later = new Date('2026-12-02T00:00:00Z');
    for (const [p, updatedAt] of [[never, setUp], [saved, later]] as const) {
      await db.userPreference.upsert({ where: { userId: p.id }, create: { userId: p.id, digest: true, updatedAt }, update: { digest: true, updatedAt } });
      await db.user.update({ where: { id: p.id }, data: { onboardedAt: setUp } });
    }
    const sql = readFileSync('prisma/migrations/0016_digest_off/migration.sql', 'utf8');
    await db.$executeRawUnsafe(sql.slice(sql.indexOf('UPDATE')));
    const on = async (p: { id: string }) => (await db.userPreference.findUniqueOrThrow({ where: { userId: p.id } })).digest;
    assert.deepEqual([await on(never), await on(saved)], [false, true]);
    assert.equal((await db.userPreference.create({ data: { userId: fresh.id } })).digest, false);
  });
});
