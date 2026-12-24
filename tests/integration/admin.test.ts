import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { call, closeDb, seedCatalogue, signUp, signUpStaff, type Person } from './auth.support.ts';
import { getRun, listPublishedCorrections, listRuns } from '@/server/admin';
import { billingService, reconcileLedger } from '@/server/billing';
import { db } from '@/server/db';
import * as allowanceRoute from '@/app/api/admin/customers/[id]/allowance/route';
import * as closeRoute from '@/app/api/admin/webhooks/[id]/close/route';
import * as correctionRoute from '@/app/api/admin/corrections/[id]/route';
import * as correctionsRoute from '@/app/api/admin/corrections/route';
import * as customerRoute from '@/app/api/admin/customers/[id]/route';
import * as customersRoute from '@/app/api/admin/customers/route';
import * as kpisRoute from '@/app/api/admin/kpis/route';
import * as planRoute from '@/app/api/admin/plans/[id]/route';
import * as priceRoute from '@/app/api/admin/prices/[id]/route';
import * as privacyRoute from '@/app/api/admin/privacy-requests/[id]/route';
import * as systemRoute from '@/app/api/admin/system/route';

let owner: Person;
let staff: Person;
before(async () => { await seedCatalogue(); owner = await signUpStaff('business_admin'); staff = await signUpStaff('staff_engineer'); });
after(async () => { await seedCatalogue(); await closeDb(); });
const actions = async (target: string) => (await db.auditLog.findMany({ where: { target }, orderBy: { createdAt: 'asc' } })).map((a) => a.action);

describe('customers', () => {
  it('finds people but masks their email in the list', async () => {
    const p = await signUp('findme');
    const r = await call(customersRoute.GET, owner.browser.request(`/x?q=${p.email}`));
    assert.equal(r.body.total, 1);
    assert.ok(!JSON.stringify(r.body).includes(p.email));
    assert.equal((await call(customerRoute.GET, owner.browser.request('/x'), { id: p.id })).body.email, p.email);
    assert.equal((await call(customerRoute.GET, owner.browser.request('/x'), { id: 'nobody' })).status, 404);
  });

  it('adjusts an allowance once per key, needs a reason, never goes below zero, and is audited', async () => {
    const p = await signUp();
    const adjust = (body: object) => call(allowanceRoute.POST, owner.browser.request('/x', 'POST', body), { id: p.id });
    const add = { unit: 'QUICK', delta: 10, reason: 'Goodwill after an outage', idempotencyKey: randomUUID() };
    assert.equal((await adjust({ ...add, reason: '' })).status, 400);
    await Promise.all([adjust(add), adjust(add), adjust(add)]);
    assert.equal((await billingService.getAllowance(p.id)).quick.remaining, 25);
    const remove = { unit: 'QUICK', delta: -20, reason: 'Added by mistake', idempotencyKey: randomUUID() };
    await adjust(remove);
    await adjust(remove);
    assert.equal((await billingService.getAllowance(p.id)).quick.remaining, 5);
    assert.equal((await adjust({ ...remove, delta: -6, idempotencyKey: randomUUID() })).status, 409);
    assert.equal((await billingService.getAllowance(p.id)).quick.remaining, 5);
    assert.deepEqual(await actions(p.id), ['allowance.adjust', 'allowance.adjust']);
    assert.deepEqual(await reconcileLedger(), []);
  });
});

describe('plans', () => {
  it('records what changed, keeps the free plan on, and drops a stale gateway plan', async () => {
    const patch = (route: unknown, id: string, body: object) => call(route, owner.browser.request('/x', 'PATCH', body), { id });
    await patch(planRoute.PATCH, 'plus', { quickPerMonth: 250, reason: 'Trial of a larger allowance' });
    const entry = await db.auditLog.findFirstOrThrow({ where: { action: 'plan.update', target: 'plus' }, orderBy: { createdAt: 'desc' } });
    assert.deepEqual(entry.meta, { quickPerMonth: { from: 200, to: 250 } });
    assert.equal(entry.actorId, owner.id);
    assert.equal((await patch(planRoute.PATCH, 'free', { active: false, reason: 'Close the free plan' })).status, 409);
    assert.equal((await patch(planRoute.PATCH, 'plus', { rank: 9, reason: 'Not allowed here' })).status, 400);
    const priced = await patch(priceRoute.PATCH, 't_plus_m', { amountMinor: 13_000, reason: 'New monthly price' });
    assert.equal((priced.body.price as { razorpayPlanId: string | null }).razorpayPlanId, null);
  });
});

describe('corrections and privacy requests', () => {
  it('creates, publishes and deletes corrections, and audits each step', async () => {
    const input = { title: 'Wrong ratio shown', description: 'A ratio used the wrong year.', affected: null, occurredAt: '2026-12-01T00:00:00Z', fixedAt: null, published: false };
    const id = ((await call(correctionsRoute.POST, owner.browser.request('/x', 'POST', input))).body.correction as { id: string }).id;
    const visible = async () => (await listPublishedCorrections()).some((c) => c.id === id);
    assert.equal(await visible(), false);
    await call(correctionRoute.PATCH, owner.browser.request('/x', 'PATCH', { published: true, fixedAt: '2026-12-02T00:00:00Z' }), { id });
    assert.equal(await visible(), true);
    await call(correctionRoute.DELETE, owner.browser.request('/x', 'DELETE'), { id });
    assert.equal(await visible(), false);
    assert.deepEqual(await actions(id), ['correction.create', 'correction.update', 'correction.delete']);
  });
  it('closes a grievance once', async () => {
    const p = await signUp();
    const request = await db.privacyRequest.create({ data: { userId: p.id, type: 'GRIEVANCE', details: 'x', dueAt: new Date() } });
    const close = () => call(privacyRoute.PATCH, owner.browser.request('/x', 'PATCH', { status: 'COMPLETED', note: 'Answered by phone' }), { id: request.id });
    assert.deepEqual([(await close()).status, (await close()).status], [200, 404]);
  });
});

describe('numbers and health', () => {
  it('counts from the tables', async () => {
    const get = async () => (await call(kpisRoute.GET, owner.browser.request('/x'))).body as unknown as { users: { new7d: number; askedLast7d: number }; received30d: { currency: string; amountMinor: number }[]; runs30d: { costMicroUsd: number } };
    const a = await get();
    const p = await signUp();
    await db.aiRun.create({ data: { userId: p.id, kind: 'QUICK_ANSWER', status: 'SUCCEEDED', input: {}, costMicroUsd: 321 } });
    await db.payment.createMany({ data: [{ userId: p.id, purpose: 'TOPUP', refId: 'x', amountMinor: 700, currency: 'INR', status: 'CAPTURED' }, { userId: p.id, purpose: 'TOPUP', refId: 'x', amountMinor: 900, currency: 'INR', status: 'REFUNDED' }] });
    const b = await get();
    const inr = (k: typeof a) => k.received30d.find((r) => r.currency === 'INR')?.amountMinor ?? 0;
    assert.deepEqual([b.users.new7d - a.users.new7d, b.users.askedLast7d - a.users.askedLast7d, inr(b) - inr(a), b.runs30d.costMicroUsd - a.runs30d.costMicroUsd], [1, 1, 700, 321]);
  });

  it('says "not configured" instead of guessing, and lists held payment events until someone closes them', async () => {
    const id = `evt_${randomUUID()}`;
    await db.webhookEvent.create({ data: { id, provider: 'razorpay', type: 'refund.processed', payload: {}, error: 'partial refund', createdAt: new Date(0) } });
    const health = async () => (await call(systemRoute.GET, staff.browser.request('/x'))).body as unknown as { services: { id: string; status: string; detail: string }[]; webhooks: { waiting: number; oldest: { id: string }[] } };
    const first = await health();
    for (const service of ['ai', 'email', 'files', 'india-data', 'sentry', 'langfuse', 'registration']) assert.equal(first.services.find((s) => s.id === service)?.status, 'not_configured', service);
    assert.equal(first.services.find((s) => s.id === 'payments')?.detail, 'Test mode');
    assert.ok(first.webhooks.oldest.some((w) => w.id === id));
    await call(closeRoute.POST, staff.browser.request('/x', 'POST', { reason: 'Refunded by hand' }), { id });
    assert.equal((await health()).webhooks.waiting, first.webhooks.waiting - 1);
  });

  it('never shows staff what was asked or answered', async () => {
    const p = await signUp();
    const secret = `HUSH-${randomUUID()}`;
    const run = await db.aiRun.create({ data: { userId: p.id, kind: 'QUICK_ANSWER', status: 'FAILED', input: { question: secret }, output: { text: secret }, evidence: { facts: [secret] }, validation: { passed: false, problems: [secret] }, error: secret, steps: { create: { ordinal: 0, type: 'tool', name: 'getFacts', input: { secret }, output: { secret }, error: secret } } } });
    const detail = await getRun(run.id);
    const list = await listRuns(new URLSearchParams({ status: 'FAILED' }), 1);
    for (const r of [detail, list]) { const text = JSON.stringify(r); assert.ok(text.includes(run.id) && !text.includes('HUSH') && !text.includes(p.id) && !text.includes(p.email)); }
    assert.deepEqual((detail.run as { validation: object }).validation, { passed: false, problemsCount: 1 });
  });
});
