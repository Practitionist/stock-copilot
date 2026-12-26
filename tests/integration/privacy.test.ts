import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { Browser, PASSWORD, blockNetwork, call, closeDb, seedCatalogue, signUp, type Person } from './auth.support.ts';
import { getIdentity, getSessionUser } from '@/server/auth/session';
import { db } from '@/server/db';
import { getAllowance } from '@/server/billing/ledger';
import { documentStorage } from '@/server/filings/storage';
import { assertConsent, purgeExpiredRecords } from '@/server/privacy';
import { STAFF_AUTHORED, USER_TABLES, countTables, type UserTable } from '@/server/privacy/inventory';
import * as consentsRoute from '@/app/api/privacy/consents/route';
import * as eraseRoute from '@/app/api/privacy/erase/route';
import * as exportRoute from '@/app/api/privacy/export/route';
import * as nomineeRoute from '@/app/api/privacy/nominee/route';
import * as overviewRoute from '@/app/api/privacy/route';
import * as requestsRoute from '@/app/api/privacy/requests/route';

before(seedCatalogue);
after(closeDb);

interface Field { name: string; kind: string; type: string }
/** Every model that belongs to a person, directly or through a parent, read from the Prisma schema itself. */
function modelsAboutPeople(): string[] {
  const { models } = (db as unknown as { _runtimeDataModel: { models: Record<string, { fields: Field[] }> } })._runtimeDataModel;
  const owned = new Set(['User']);
  const points = /^(userId|ownerUserId|sessionId|actorId|createdBy|email)$/;
  for (let size = 0; size !== owned.size;) {
    size = owned.size;
    for (const [name, { fields }] of Object.entries(models)) {
      const scalars = new Set(fields.filter((f) => f.kind !== 'object').map((f) => f.name));
      if ([...scalars].some((s) => points.test(s)) || fields.some((f) => f.kind === 'object' && owned.has(f.type) && scalars.has(`${f.name}Id`))) owned.add(name);
    }
  }
  return [...owned].sort();
}

const MARK = 'ZQMARKZQ';
/** One row or more in every table that can hold something about a person. */
async function fillEverything(p: Person) {
  const [userId, m] = [p.id, `${MARK} text`];
  const instrumentId = 'TEST:PRIV';
  await db.instrument.upsert({ where: { id: instrumentId }, update: {}, create: { id: instrumentId, exchange: 'TEST', symbol: 'PRIV', name: 'Test Priv', country: 'IN', currency: 'INR' } });
  await db.twoFactor.create({ data: { userId, secret: 'SECRETVALUE', backupCodes: 'SECRETVALUE' } });
  await db.userPreference.create({ data: { userId } });
  const conversation = await db.conversation.create({ data: { userId, title: m, messages: { create: { role: 'user', content: { type: 'question', text: m } } } } });
  await db.aiRun.create({ data: { userId, kind: 'QUICK_ANSWER', status: 'SUCCEEDED', instrumentId, conversationId: conversation.id, idempotencyKey: `${userId}:1`, input: { question: m }, evidence: { facts: [m] }, output: { text: m }, validation: { text: m }, error: m, inputTokens: 5, requestId: randomUUID(), steps: { create: { ordinal: 0, type: 'model', name: 'answer', input: { m }, output: { m }, error: m } } } });
  await db.aiRun.create({ data: { userId, kind: 'QUICK_ANSWER', status: 'RUNNING', input: { question: m } } });
  await db.board.create({ data: { userId, conversationId: conversation.id, title: m, versions: { create: { version: 1, by: 'PERSON', operations: [{ m }], state: { title: m } } }, share: { create: { tokenHash: `SECRETVALUE${userId}`, title: m, version: 1, state: { title: m } } } } });
  await db.savedScreen.create({ data: { userId, name: m, query: { m } } });
  await db.thesis.create({ data: { userId, instrumentId, title: m, summary: m, claims: { create: { ordinal: 0, text: m, kind: 'TEXT', checks: { create: { triggerKey: 'x', result: 'HOLDS', explanation: m } } } } } });
  await db.watchlist.create({ data: { userId, name: m, items: { create: { instrumentId } } } });
  await db.companyLook.create({ data: { userId, instrumentId, visitAt: new Date(), state: { m } } });
  await db.investorPortfolio.create({ data: { userId, name: m, holdings: { create: { instrumentId, quantity: 1, avgCost: 2 } } } });
  const filing = await db.filing.create({ data: { ownerUserId: userId, instrumentId, type: 'OTHER', title: m, source: 'upload', licence: 'USER', chunks: { create: { ordinal: 0, text: m, tokenCount: 2 } }, report: { create: { status: 'CONFIRMED', read: { m }, edits: { m } } }, figures: { create: { basis: 'CONSOLIDATED', periodEnd: new Date('2026-03-31'), reportEnd: new Date('2026-03-31'), entityType: 'GENERAL', currency: 'INR', items: { m }, places: { m } } } } });
  await db.statementPeriod.create({ data: { instrumentId, filingId: filing.id, basis: 'CONSOLIDATED', periodType: 'ANNUAL', periodEnd: new Date('2026-03-31'), version: Math.floor(Math.random() * 1e9), fiscalLabel: 'FY2026', currency: 'INR', items: { m }, source: 'upload', licence: 'USER' } });
  await db.guidanceItem.create({ data: { instrumentId, filingId: filing.id, topic: m, quote: m, chunkId: 'c' } });
  await db.notification.create({ data: { userId, type: 'DIGEST', title: m, body: m, href: '/', dedupeKey: 'k' } });
  const now = Date.now();
  await db.subscription.create({ data: { userId, planId: 'plus', priceId: 't_plus_m', status: 'ACTIVE', razorpayId: `sub_${userId}`, currentPeriodStart: new Date(now - 1000), currentPeriodEnd: new Date(now + 1e9) } });
  const grant = await db.creditGrant.create({ data: { userId, unit: 'QUICK', amount: 2, remaining: 1, source: 'TOPUP', idempotencyKey: `p:${userId}` } });
  await db.usageEntry.create({ data: { userId, grantId: grant.id, delta: -1, kind: 'DEBIT', idempotencyKey: `p:${userId}`, runId: 'r' } });
  await db.payment.create({ data: { userId, purpose: 'TOPUP', refId: 't_quick_5', amountMinor: 5000, currency: 'INR', status: 'CAPTURED' } });
  await db.consentRecord.create({ data: { userId, purpose: 'AI_PROCESSING', granted: true, noticeVersion: 'x' } });
  await db.privacyRequest.create({ data: { userId, type: 'CORRECTION', details: m, dueAt: new Date() } });
  await db.nominee.create({ data: { userId, name: m, contact: m } });
  await db.auditLog.create({ data: { actorId: 'staff', action: 'allowance.adjust', target: userId, reason: m, meta: { m } } });
  await db.verification.create({ data: { id: randomUUID(), identifier: `reset-${p.email}`, value: userId, expiresAt: new Date(now + 1e6) } });
}
/** Looks for a piece of text in every column of every table. */
async function tablesContaining(text: string): Promise<string[]> {
  const tables = await db.$queryRaw<{ t: string }[]>`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public'`;
  const found: string[] = [];
  for (const { t } of tables) {
    const [{ n }] = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${t}" AS x WHERE x::text ILIKE $1`, `%${text}%`);
    if (n > 0) found.push(t);
  }
  return found.sort();
}
const cancelCalls: string[] = [];
const fakeCancel = (ok: boolean) => { globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => { cancelCalls.push(`${new URL(String(input)).pathname} ${String(init?.body)}`); return ok ? Response.json({ id: 'sub' }) : new Response('', { status: 500 }); }) as typeof fetch; };
const erase = (p: Person, body: object) => call(eraseRoute.POST, p.browser.request('/api/privacy/erase', 'POST', body));

describe('coverage', () => {
  it('lists every model that points at a person in the export and erasure inventory', () => {
    const missing = modelsAboutPeople().filter((m) => !(m in USER_TABLES) && !(m in STAFF_AUTHORED));
    assert.deepEqual(missing, [], 'Add these to src/server/privacy/inventory.ts');
  });
});

describe('download', () => {
  it('contains rows from every table, no secrets and nobody else', async () => {
    const [p, other] = [await signUp('export'), await signUp('stranger')];
    await fillEverything(p);
    const response = await call(exportRoute.GET, p.browser.request('/api/privacy/export'));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition')!, /attachment/);
    const data = response.body.data as Record<UserTable, object[]>;
    const counts = await countTables(db, { id: p.id });
    for (const name of Object.keys(USER_TABLES) as UserTable[]) {
      assert.ok(data[name].length > 0, `${name} is empty: seed it in fillEverything`);
      // The download adds its own entry to the requests after reading them.
      assert.equal(counts.get(name), data[name].length + (name === 'PrivacyRequest' ? 1 : 0), `${name} is counted wrongly`);
    }
    const text = JSON.stringify(response.body);
    assert.ok(!text.includes('SECRETVALUE') && !text.includes('"password"') && !text.includes('"token"') && !text.includes(other.email));
    assert.equal((await call(exportRoute.GET, new Browser().request('/api/privacy/export'))).status, 401);
  });

  it('gives the plan and allowance the site shows, not columns nothing reads', async () => {
    const p = await signUp();
    const { body } = await call(exportRoute.GET, p.browser.request('/api/privacy/export'));
    const shown = await getAllowance(p.id);
    assert.deepEqual(body.plan, { name: (await db.plan.findUniqueOrThrow({ where: { id: shown.planId } })).name, quickAnswers: shown.quick, fullReports: shown.deep, resetsAt: shown.resetsAt });
    assert.doesNotMatch(JSON.stringify(body), /planTier|creditBalance|Starter Free|onboardingStep|onboardingPreferences/);
  });
});

describe('consent and requests', () => {
  it('is opt-in, blocks AI use after withdrawal, and keeps the history', async () => {
    const p = await signUp();
    await assert.rejects(assertConsent(p.id, 'AI_PROCESSING'), /turned off/);
    const set = (granted: boolean, purpose = 'AI_PROCESSING') => call(consentsRoute.POST, p.browser.request('/x', 'POST', { purpose, granted }));
    assert.equal((await set(true)).status, 200);
    await assertConsent(p.id, 'AI_PROCESSING');
    await set(true);
    await set(false);
    await assert.rejects(assertConsent(p.id, 'AI_PROCESSING'), (e) => (e as { code: string }).code === 'FORBIDDEN');
    assert.equal(await db.consentRecord.count({ where: { userId: p.id } }), 2);
    assert.equal((await set(false, 'ACCOUNT')).status, 409);
    await assert.rejects(db.consentRecord.updateMany({ where: { userId: p.id }, data: { granted: true } }), /append-only/);
  });
  it('takes a grievance due in 90 days and a nominee, visible only to their owner', async () => {
    const [p, other] = [await signUp(), await signUp()];
    const r = (await call(requestsRoute.POST, p.browser.request('/x', 'POST', { type: 'GRIEVANCE', details: 'Something is wrong here' }))).body.request as { dueAt: string; createdAt: string };
    assert.equal(Math.round((Date.parse(r.dueAt) - Date.parse(r.createdAt)) / 86_400_000), 90);
    await call(nomineeRoute.PUT, p.browser.request('/x', 'PUT', { name: 'Nominee', contact: 'phone 12345' }));
    const mine = (await call(overviewRoute.GET, p.browser.request('/x'))).body;
    const theirs = (await call(overviewRoute.GET, other.browser.request('/x'))).body;
    assert.deepEqual([(mine.requests as object[]).length, (theirs.requests as object[]).length, theirs.nominee], [1, 0, null]);
    assert.deepEqual(mine.nominee, { name: 'Nominee', contact: 'phone 12345' });
    await call(nomineeRoute.DELETE, p.browser.request('/x', 'DELETE'));
    assert.equal(await db.nominee.count({ where: { userId: p.id } }), 0);
  });
});

describe('erasure', () => {
  it('needs the exact phrase and the password, and stops if the subscription cannot be stopped', async () => {
    const p = await signUp();
    await db.subscription.create({ data: { userId: p.id, planId: 'plus', priceId: 't_plus_m', status: 'ACTIVE', razorpayId: `sub_${p.id}`, currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 1e9) } });
    assert.equal((await erase(p, { confirm: 'delete my account', password: PASSWORD })).status, 400);
    assert.equal((await erase(p, { confirm: 'DELETE MY ACCOUNT' })).status, 403);
    assert.equal((await erase(p, { confirm: 'DELETE MY ACCOUNT', password: 'wrong password' })).status, 403);
    fakeCancel(false);
    // While it runs nobody can sign in or use the account. When it fails, everything works again.
    const signIn = () => new Browser().auth('/sign-in/email', { email: p.email, password: PASSWORD });
    const during: unknown[] = [];
    const failing = globalThis.fetch;
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => { const r = await signIn(); during.push(r.status, r.body?.message, await getSessionUser(p.browser.headers)); return failing(...args); }) as typeof fetch;
    assert.equal((await erase(p, { confirm: 'DELETE MY ACCOUNT', password: PASSWORD })).status, 503);
    blockNetwork();
    assert.deepEqual(during.slice(0, 3), [403, 'This account is closed or being deleted, so nobody can sign in to it.', null]);
    assert.ok(await getSessionUser(p.browser.headers));
    assert.equal((await signIn()).status, 200);
  });

  it('asks a Google-only account to sign in again when the session is old', async () => {
    const p = await signUp();
    await db.account.updateMany({ where: { userId: p.id }, data: { providerId: 'google', password: null } });
    await db.session.updateMany({ where: { userId: p.id }, data: { createdAt: new Date(Date.now() - 3_600_000) } });
    assert.equal(((await erase(p, { confirm: 'DELETE MY ACCOUNT' })).body.error?.details as { reason: string }).reason, 'SIGN_IN_AGAIN');
    await db.session.updateMany({ where: { userId: p.id }, data: { createdAt: new Date() } });
    assert.equal((await erase(p, { confirm: 'DELETE MY ACCOUNT' })).status, 200);
  });

  it('removes every trace except the kept records, and says exactly what was kept', async () => {
    await db.privacyRequest.deleteMany({ where: { details: { contains: MARK } } });
    const [p, neighbour] = [await signUp('erase'), await signUp('neighbour')];
    await db.$executeRawUnsafe(`DELETE FROM better_auth_users WHERE email LIKE 'export-%'`);
    for (const t of ['audit_logs', 'statement_periods', 'ai_runs', 'filings']) await db.$executeRawUnsafe(`DELETE FROM "${t}" x WHERE x::text LIKE '%${MARK}%'`);
    await fillEverything(p);
    const conversation = await db.conversation.create({ data: { userId: neighbour.id, title: 'mine' } });
    const storageKey = `uploads/${p.id}/test.pdf`;
    await documentStorage().put(storageKey, new TextEncoder().encode(MARK), 'application/pdf');
    await db.filing.updateMany({ where: { ownerUserId: p.id }, data: { storageKey } });
    const runs = await db.aiRun.findMany({ where: { userId: p.id }, select: { id: true } });
    const payment = await db.payment.findFirstOrThrow({ where: { userId: p.id } });
    assert.ok((await tablesContaining(MARK)).length >= 18);

    fakeCancel(true);
    const { status, body, headers } = await erase(p, { confirm: 'DELETE MY ACCOUNT', password: PASSWORD });
    blockNetwork();
    assert.equal(status, 200, JSON.stringify(body));
    assert.ok(cancelCalls.some((c) => c === `/v1/subscriptions/sub_${p.id}/cancel {"cancel_at_cycle_end":0}`));
    assert.match(headers.get('set-cookie')!, /session_token=;/);

    assert.equal(await documentStorage().get(storageKey), null);
    assert.deepEqual((body.deleted as { table: string; count: number }[]).filter((d) => ['Filing', 'StatementPeriod'].includes(d.table)).map((d) => d.count), [1, 1]);
    assert.deepEqual(await tablesContaining(MARK), []);
    assert.deepEqual(await tablesContaining(p.email), []);
    // Only the staff log keeps the internal id, as the report says.
    assert.deepEqual(await tablesContaining(p.id), ['audit_logs']);
    assert.equal(await getIdentity(p.browser.headers), null);

    const kept = Object.fromEntries((body.kept as { rule: string; count: number }[]).map((k) => [k.rule, k.count]));
    // Two runs; one consent; the correction and this deletion; one payment; one staff action.
    assert.deepEqual(kept, { PROCESSING_LOG: 2, CONSENT_PROOF: 1, PRIVACY_REQUEST: 2, FINANCIAL: 1, STAFF_AUDIT: 1 });
    for (const run of await db.aiRun.findMany({ where: { id: { in: runs.map((r) => r.id) } } })) assert.deepEqual([run.userId, run.input, run.output, run.evidence, run.validation, run.error, run.conversationId], [null, {}, null, {}, null, null, null]);
    assert.equal(await db.aiRun.count({ where: { id: { in: runs.map((r) => r.id) }, status: 'CANCELLED' } }), 1);
    const paid = await db.payment.findUniqueOrThrow({ where: { id: payment.id } });
    assert.deepEqual([paid.userId, paid.amountMinor], [null, 5000]);
    const request = await db.privacyRequest.findUniqueOrThrow({ where: { id: body.requestId as string } });
    assert.deepEqual([request.status, request.userId], ['COMPLETED', null]);
    assert.ok(await db.conversation.findUnique({ where: { id: conversation.id } }));
  });

  it('purges the rest when one part fails, and still says that it failed', async () => {
    const old = new Date(Date.now() - 370 * 86_400_000), run = await db.aiRun.create({ data: { userId: null, createdAt: old, kind: 'QUICK_ANSWER', input: {} } });
    const audit = await db.auditLog.create({ data: { action: 'x', target: 'y', createdAt: old } });
    await db.$executeRaw`CREATE FUNCTION test_locked() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'consents are locked'; END $$`;
    await db.$executeRaw`CREATE TRIGGER test_locked BEFORE DELETE ON consent_records EXECUTE FUNCTION test_locked()`;
    try { await assert.rejects(purgeExpiredRecords(), /consents are locked/); } finally { await db.$executeRaw`DROP FUNCTION test_locked() CASCADE`; }
    assert.deepEqual([await db.aiRun.count({ where: { id: run.id } }), await db.auditLog.count({ where: { id: audit.id } })], [0, 0]);
  });
  it('purges kept records only when their time is up, and never a live account', async () => {
    const p = await signUp();
    const old = new Date(Date.now() - 370 * 86_400_000);
    const make = (userId: string | null, createdAt: Date) => db.aiRun.create({ data: { userId, createdAt, kind: 'QUICK_ANSWER', input: {} } });
    const [gone, recent, live] = [await make(null, old), await make(null, new Date()), await make(p.id, old)];
    const payment = await db.payment.create({ data: { purpose: 'TOPUP', refId: 'x', amountMinor: 1, currency: 'INR', createdAt: old } });
    await purgeExpiredRecords();
    const left = await db.aiRun.findMany({ where: { id: { in: [gone.id, recent.id, live.id] } }, select: { id: true } });
    assert.deepEqual(left.map((r) => r.id).sort(), [recent.id, live.id].sort());
    assert.ok(await db.payment.findUnique({ where: { id: payment.id } }));
  });
});
