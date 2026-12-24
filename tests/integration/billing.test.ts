import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { blockNetwork, call, closeDb, seedCatalogue, signUp, type Person } from './auth.support.ts';
import { billingService, getCatalogue, listUsage, reconcileLedger, runBillingMaintenance } from '@/server/billing';
import { addMonths } from '@/server/billing/periods';
import { db } from '@/server/db';
import { resetEnvForTests } from '@/server/env';
import * as cancelRoute from '@/app/api/billing/cancel/route';
import * as checkoutRoute from '@/app/api/billing/checkout/route';
import * as paymentsRoute from '@/app/api/billing/payments/route';
import * as webhookRoute from '@/app/api/billing/webhook/route';

/* ---- a stand-in for Razorpay ---- */
const remote: { path: string; body: Record<string, unknown> }[] = [];
const fakeRazorpay = () => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.host, 'api.razorpay.com');
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    remote.push({ path: url.pathname, body });
    const id = randomUUID().replace(/-/g, '').slice(0, 14);
    if (url.pathname === '/v1/orders') return Response.json({ id: `order_${id}`, amount: body.amount, currency: body.currency });
    if (url.pathname === '/v1/subscriptions') return Response.json({ id: `sub_${id}` });
    return Response.json({ id: url.pathname.split('/')[3] });
  }) as typeof fetch;
};
const send = (event: string, payload: Record<string, unknown>, opts: { id?: string; signature?: string; tamper?: (raw: string) => string } = {}) => {
  const raw = JSON.stringify({ event, created_at: 1, payload });
  const signature = opts.signature ?? createHmac('sha256', 'fixture-webhook-secret').update(raw).digest('hex');
  const request = new Request('http://localhost:3000/api/billing/webhook', { method: 'POST', body: opts.tamper ? opts.tamper(raw) : raw, headers: { 'x-razorpay-signature': signature, 'x-razorpay-event-id': opts.id ?? `evt_${randomUUID()}` } });
  return call(webhookRoute.POST, request);
};
const paymentEntity = (o: Record<string, unknown>) => ({ entity: { id: `pay_${randomUUID()}`, currency: 'INR', status: 'captured', email: 'payer@example.test', contact: '+910000000000', ...o } });
const checkout = (p: Person, body: Record<string, unknown>) => call(checkoutRoute.POST, p.browser.request('/api/billing/checkout', 'POST', { idempotencyKey: randomUUID(), ...body }));
async function buy(p: Person, body: Record<string, unknown>) {
  const session = await checkout(p, body);
  assert.equal(session.status, 200, JSON.stringify(session.body));
  const payment = paymentEntity({ order_id: session.body.orderId, amount: session.body.amountMinor });
  return { session: session.body, payment, result: await send('payment.captured', { payment }) };
}
const run = (userId: string, depth: 'quick' | 'deep' = 'quick', runId: string = randomUUID()) => billingService.debitForRun({ userId, runId, depth }).then(() => runId);
/** Leaves the person with exactly `n` quick units and nothing else. */
async function onlyUnits(userId: string, n: number) {
  await billingService.getAllowance(userId);
  await db.creditGrant.deleteMany({ where: { userId } });
  await db.creditGrant.createMany({ data: [{ userId, unit: 'QUICK', amount: 0, remaining: 0, source: 'FREE', idempotencyKey: await freeKey(userId) }, { userId, unit: 'DEEP', amount: 0, remaining: 0, source: 'FREE', idempotencyKey: `trial:${userId}:DEEP` }, { userId, unit: 'QUICK', amount: n, remaining: n, source: 'TOPUP', idempotencyKey: `t:${randomUUID()}` }] });
}
const freeKey = async (userId: string) => { const { calendarMonth } = await import('@/server/billing/periods'); return `free:${userId}:QUICK:${calendarMonth(new Date()).key}`; };
const rejectsWith = (code: string) => (e: unknown) => (e as { code?: string }).code === code;

before(async () => { await seedCatalogue(); fakeRazorpay(); });
after(async () => { blockNetwork(); await closeDb(); });

describe('allowance and ledger', () => {
  it('issues the free month and one deep trial once, even when asked in parallel', async () => {
    const p = await signUp();
    const views = await Promise.all(Array.from({ length: 6 }, () => billingService.getAllowance(p.id)));
    for (const v of views) assert.deepEqual([v.planId, v.quick, v.deep, v.theses], ['free', { remaining: 15, total: 15 }, { remaining: 1, total: 1 }, { used: 0, limit: 2 }]);
    assert.equal(await db.creditGrant.count({ where: { userId: p.id } }), 2);
  });

  it('lets exactly 5 of 20 parallel debits through when 5 units are left', async () => {
    const p = await signUp();
    await onlyUnits(p.id, 5);
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => run(p.id)));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 5);
    for (const r of results) if (r.status === 'rejected') assert.equal(r.reason.code, 'ALLOWANCE_EXHAUSTED');
    assert.equal((await billingService.getAllowance(p.id)).quick.remaining, 0);
    assert.equal(await db.usageEntry.count({ where: { userId: p.id } }), 5);
  });

  it('charges one run once, and refunds it once, in parallel', async () => {
    const p = await signUp();
    const runId = randomUUID();
    await Promise.all(Array.from({ length: 8 }, () => run(p.id, 'quick', runId)));
    assert.equal((await billingService.getAllowance(p.id)).quick.remaining, 14);
    await Promise.all(Array.from({ length: 8 }, () => billingService.refundRun(runId, 'mostly removed')));
    assert.equal((await billingService.getAllowance(p.id)).quick.remaining, 15);
    await billingService.refundRun(randomUUID(), 'never charged');
    const other = await signUp();
    await assert.rejects(run(other.id, 'quick', runId), rejectsWith('CONFLICT'));
  });

  it('spends plan, then the top-up that expires first', async () => {
    const p = await signUp();
    await onlyUnits(p.id, 0);
    const day = 86_400_000;
    const make = (key: string, source: string, remaining: number, days: number) => db.creditGrant.create({ data: { id: `${key}-${p.id}`, userId: p.id, unit: 'QUICK', amount: remaining, remaining, source, idempotencyKey: `${key}:${p.id}`, expiresAt: new Date(Date.now() + days * day) } });
    await make('late', 'TOPUP', 1, 300);
    await make('soon', 'TOPUP', 1, 5);
    await make('plan', 'PLAN', 1, 20);
    await make('gone', 'TOPUP', 9, -1);
    const used: string[] = [];
    for (let i = 0; i < 3; i += 1) { const id = await run(p.id); used.push((await db.usageEntry.findFirstOrThrow({ where: { runId: id } })).grantId.split('-')[0]); }
    assert.deepEqual(used, ['plan', 'soon', 'late']);
    await assert.rejects(run(p.id), rejectsWith('ALLOWANCE_EXHAUSTED'));
  });

  it('never pays for a full report with quick answers', async () => {
    const p = await signUp();
    await onlyUnits(p.id, 9);
    await db.creditGrant.updateMany({ where: { userId: p.id, unit: 'DEEP' }, data: { remaining: 0 } });
    await assert.rejects(run(p.id, 'deep'), rejectsWith('ALLOWANCE_EXHAUSTED'));
    assert.equal((await billingService.getAllowance(p.id)).quick.remaining, 9);
  });

  it('shows people only their own usage', async () => {
    const [a, b] = [await signUp(), await signUp()];
    await run(a.id);
    const { rows } = await listUsage(a.id);
    assert.deepEqual(rows.map((r) => r.description), ['Quick answer']);
    assert.deepEqual((await listUsage(b.id, rows[0].id)).rows, []);
  });

  it('enforces the thesis limit', async () => {
    const p = await signUp();
    await db.instrument.upsert({ where: { id: 'TEST:BILL' }, update: {}, create: { id: 'TEST:BILL', exchange: 'TEST', symbol: 'BILL', name: 'Test Bill', country: 'IN', currency: 'INR' } });
    for (const status of ['INTACT', 'ARCHIVED', 'DRAFT', 'BROKEN'] as const) { await billingService.assertThesisSlot(p.id); await db.thesis.create({ data: { userId: p.id, instrumentId: 'TEST:BILL', title: 't', summary: '', status } }); }
    await assert.rejects(billingService.assertThesisSlot(p.id), rejectsWith('PLAN_LIMIT'));
  });

  it('refuses edits to the ledger in the database itself', async () => {
    const p = await signUp();
    await run(p.id);
    await assert.rejects(db.usageEntry.updateMany({ where: { userId: p.id }, data: { delta: -9 } }), /append-only/);
  });
});

describe('top-ups', () => {
  it('grants only from the webhook, once, for duplicates and different events about one payment', async () => {
    const p = await signUp();
    const session = (await checkout(p, { purpose: 'TOPUP', packId: 't_quick_5' })).body;
    assert.equal((await billingService.getAllowance(p.id)).quick.total, 15);
    const payment = paymentEntity({ order_id: session.orderId, amount: session.amountMinor });
    const id = `evt_${randomUUID()}`;
    const results = await Promise.all([...Array.from({ length: 5 }, () => send('payment.captured', { payment }, { id })), send('order.paid', { payment }), send('payment.captured', { payment })]);
    assert.deepEqual(results.map((r) => r.status), results.map(() => 200));
    assert.equal(results.filter((r) => r.body.status === 'applied').length, 1);
    assert.equal((await billingService.getAllowance(p.id)).quick.total, 20);
    const stored = JSON.stringify(await db.webhookEvent.findUniqueOrThrow({ where: { id } }));
    assert.ok(!stored.includes('payer@example.test') && !stored.includes('+91'));
    const paid = (await call(paymentsRoute.GET, p.browser.request('/api/billing/payments'))).body.payments as { status: string }[];
    assert.deepEqual(paid.map((x) => x.status), ['CAPTURED']);
  });

  it('refuses a wrong signature, a changed body and a missing signature', async () => {
    const p = await signUp();
    const s = (await checkout(p, { purpose: 'TOPUP', packId: 't_quick_5' })).body;
    const payment = paymentEntity({ order_id: s.orderId, amount: s.amountMinor });
    assert.equal((await send('payment.captured', { payment }, { signature: 'a'.repeat(64) })).status, 403);
    assert.equal((await send('payment.captured', { payment }, { signature: '' })).status, 403);
    assert.equal((await send('payment.captured', { payment }, { tamper: (raw) => `${raw} ` })).status, 403);
    assert.equal((await billingService.getAllowance(p.id)).quick.total, 15);
  });

  it('holds a payment whose amount or currency is not what we asked for', async () => {
    const p = await signUp();
    const s = (await checkout(p, { purpose: 'TOPUP', packId: 't_quick_5' })).body;
    for (const wrong of [{ amount: 100 }, { amount: s.amountMinor, currency: 'USD' }]) {
      const id = `evt_${randomUUID()}`;
      assert.equal((await send('payment.captured', { payment: paymentEntity({ order_id: s.orderId, ...wrong }) }, { id })).body.status, 'held');
      const row = await db.webhookEvent.findUniqueOrThrow({ where: { id } });
      assert.equal(row.processedAt, null);
      assert.match(row.error!, /amount or currency/);
    }
    assert.equal((await billingService.getAllowance(p.id)).quick.total, 15);
    assert.equal((await db.payment.findUniqueOrThrow({ where: { id: s.paymentId as string } })).status, 'CREATED');
  });

  it('accepts a successful retry after a failed attempt, and ignores a late failure notice', async () => {
    const p = await signUp();
    const s = (await checkout(p, { purpose: 'TOPUP', packId: 't_quick_5' })).body;
    await send('payment.failed', { payment: paymentEntity({ order_id: s.orderId, amount: s.amountMinor, status: 'failed' }) });
    await send('payment.captured', { payment: paymentEntity({ order_id: s.orderId, amount: s.amountMinor }) });
    await send('payment.failed', { payment: paymentEntity({ order_id: s.orderId, amount: s.amountMinor, status: 'failed' }) });
    assert.equal((await db.payment.findUniqueOrThrow({ where: { id: s.paymentId as string } })).status, 'CAPTURED');
    assert.equal((await billingService.getAllowance(p.id)).quick.total, 20);
  });

  it('takes back what is left on a refund, once, and handles the refund arriving first', async () => {
    const p = await signUp();
    const { payment } = await buy(p, { purpose: 'TOPUP', packId: 't_quick_5' });
    const refund = { entity: { id: 'rfnd_1', payment_id: payment.entity.id, amount: 5000, status: 'processed' } };
    const refundedPayment = { entity: { ...payment.entity, amount: 5000, amount_refunded: 5000 } };
    await send('refund.processed', { refund, payment: refundedPayment });
    await send('payment.refunded', { payment: refundedPayment });
    assert.equal((await billingService.getAllowance(p.id)).quick.remaining, 15);

    const s = (await checkout(p, { purpose: 'TOPUP', packId: 't_quick_5' })).body;
    const early = paymentEntity({ order_id: s.orderId, amount: s.amountMinor, amount_refunded: s.amountMinor });
    await send('refund.processed', { refund: { entity: { id: 'rfnd_2', payment_id: early.entity.id, amount: 5000 } }, payment: early });
    assert.equal((await send('payment.captured', { payment: early })).body.status, 'ignored');
    assert.equal((await billingService.getAllowance(p.id)).quick.remaining, 15);
  });

  it('asks for a resend when the refund has nothing to match yet, and holds partial refunds', async () => {
    assert.equal((await send('refund.processed', { refund: { entity: { id: 'r', payment_id: `pay_${randomUUID()}`, amount: 1 } } })).status, 503);
    const p = await signUp();
    const { payment } = await buy(p, { purpose: 'TOPUP', packId: 't_quick_5' });
    assert.equal((await send('refund.processed', { refund: { entity: { id: 'r', payment_id: payment.entity.id, amount: 100 } } })).body.status, 'held');
    assert.equal((await billingService.getAllowance(p.id)).quick.total, 20);
  });

  it('makes one order for a double click', async () => {
    const p = await signUp();
    const idempotencyKey = randomUUID();
    const [a, b] = [await checkout(p, { purpose: 'TOPUP', packId: 't_quick_5', idempotencyKey }), await checkout(p, { purpose: 'TOPUP', packId: 't_quick_5', idempotencyKey })];
    assert.equal(a.body.orderId, b.body.orderId);
    assert.equal(await db.payment.count({ where: { userId: p.id } }), 1);
  });
});

describe('plans', () => {
  it('starts a yearly plan, upgrades with credit for unused time, and refunds back to free', async () => {
    const p = await signUp();
    await buy(p, { purpose: 'SUBSCRIPTION', priceId: 't_plus_y' });
    const plus = await billingService.getAllowance(p.id);
    assert.deepEqual([plus.planId, plus.quick.total, plus.theses.limit, plus.status], ['plus', 200, 15, 'ACTIVE']);
    assert.equal((await checkout(p, { purpose: 'SUBSCRIPTION', priceId: 't_plus_y' })).status, 409);

    const { session, payment } = await buy(p, { purpose: 'SUBSCRIPTION', priceId: 't_pro_y' });
    assert.ok(Math.abs((session.amountMinor as number) - 240_000) <= 2, String(session.amountMinor));
    const pro = await billingService.getAllowance(p.id);
    assert.deepEqual([pro.planId, pro.theses.limit], ['pro', 100]);
    assert.equal((await checkout(p, { purpose: 'SUBSCRIPTION', priceId: 't_plus_y' })).status, 409);

    await send('refund.processed', { refund: { entity: { id: 'r', payment_id: payment.entity.id, amount: session.amountMinor } } });
    const free = await billingService.getAllowance(p.id);
    assert.deepEqual([free.planId, free.theses.limit], ['free', 2]);
    assert.ok(free.quick.remaining <= 215);
  });

  it('keeps access until the period ends after cancelling, then falls back to free', async () => {
    const p = await signUp();
    await buy(p, { purpose: 'SUBSCRIPTION', priceId: 't_plus_y' });
    const cancelled = await call(cancelRoute.POST, p.browser.request('/x', 'POST'));
    assert.equal(cancelled.status, 200);
    const still = await billingService.getAllowance(p.id);
    assert.deepEqual([still.planId, still.cancelAtPeriodEnd, still.status], ['plus', true, 'CANCELLED']);
    const past = new Date(Date.now() - 1000);
    await db.subscription.updateMany({ where: { userId: p.id }, data: { currentPeriodStart: addMonths(past, -12), currentPeriodEnd: past } });
    assert.equal((await billingService.getAllowance(p.id)).planId, 'free');
    await runBillingMaintenance();
    assert.equal((await db.subscription.findFirstOrThrow({ where: { userId: p.id } })).status, 'EXPIRED');
  });

  it('gives a new allowance each month of a yearly plan', async () => {
    const p = await signUp();
    await buy(p, { purpose: 'SUBSCRIPTION', priceId: 't_plus_y' });
    await run(p.id);
    const start = new Date(Date.now() - 40 * 86_400_000);
    await db.subscription.updateMany({ where: { userId: p.id }, data: { currentPeriodStart: start, currentPeriodEnd: addMonths(start, 12) } });
    await billingService.getAllowance(p.id);
    const grants = await db.creditGrant.findMany({ where: { userId: p.id, source: 'PLAN', unit: 'QUICK' }, orderBy: { startsAt: 'desc' } });
    assert.equal(grants.length, 2);
    assert.equal(grants.filter((g) => g.idempotencyKey.endsWith(addMonths(start, 1).toISOString())).length, 1);
  });

  it('runs a monthly plan through first charge, renewal, late and duplicate events', async () => {
    const p = await signUp();
    const s = (await checkout(p, { purpose: 'SUBSCRIPTION', priceId: 't_plus_m' })).body;
    assert.equal(s.orderId, null);
    const now = Math.floor(Date.now() / 1000);
    const month = 30 * 86_400;
    const sub = (from: number, extra = {}) => ({ entity: { id: s.subscriptionId, status: 'active', current_start: from, current_end: from + month, ...extra } });
    const charge = (from: number, payment = paymentEntity({ amount: 12_000, order_id: `order_${randomUUID()}` })) => send('subscription.charged', { subscription: sub(from), payment });

    assert.equal((await charge(now - 60, paymentEntity({ amount: 1 }))).body.status, 'held');
    assert.equal((await billingService.getAllowance(p.id)).planId, 'free');
    const first = paymentEntity({ amount: 12_000, order_id: 'order_of_invoice' });
    // The gateway also reports the same money as payment.captured, for an order we never made.
    assert.equal((await send('payment.captured', { payment: first })).body.status, 'ignored');
    assert.equal((await charge(now - 60, first)).body.status, 'applied');
    assert.equal((await charge(now - 60, first)).body.status, 'ignored');
    assert.equal((await billingService.getAllowance(p.id)).planId, 'plus');

    const renewal = paymentEntity({ amount: 12_000 });
    assert.equal((await charge(now - 60 + month, renewal)).body.status, 'applied');
    const end = (await db.subscription.findUniqueOrThrow({ where: { razorpayId: s.subscriptionId as string } })).currentPeriodEnd;
    assert.equal((await charge(now - 60, paymentEntity({ amount: 12_000 }))).body.status, 'ignored'); // an older month, late
    assert.equal((await send('subscription.pending', { subscription: sub(now) })).body.status, 'ignored');
    const after = await db.subscription.findUniqueOrThrow({ where: { razorpayId: s.subscriptionId as string } });
    assert.deepEqual([after.currentPeriodEnd, after.status], [end, 'ACTIVE']);
    await send('subscription.cancelled', { subscription: sub(now) });
    assert.equal((await db.subscription.findUniqueOrThrow({ where: { id: after.id } })).status, 'CANCELLED');
  });

  it('asks for a resend when a charge arrives before we know the subscription', async () => {
    const r = await send('subscription.charged', { subscription: { entity: { id: `sub_${randomUUID()}`, current_start: 1, current_end: 2 } }, payment: paymentEntity({ amount: 1 }) });
    assert.equal(r.status, 503);
  });

  it('says so when monthly billing has no gateway plan', async () => {
    const p = await signUp();
    const r = await checkout(p, { purpose: 'SUBSCRIPTION', priceId: 't_pro_m' });
    assert.deepEqual([r.status, r.body.error?.code], [503, 'NOT_CONFIGURED']);
  });
});

describe('gates', () => {
  const withEnv = async (changes: Record<string, string | undefined>, work: () => Promise<void>) => {
    const old = Object.fromEntries(Object.keys(changes).map((k) => [k, process.env[k]]));
    const set = (values: Record<string, string | undefined>) => { for (const [k, v] of Object.entries(values)) if (v === undefined) delete process.env[k]; else process.env[k] = v; resetEnvForTests(); };
    set(changes);
    try { await work(); } finally { set(old); }
  };
  it('refuses a live key outside registered production, and never calls the gateway with it', async () => {
    const p = await signUp();
    for (const extra of [{}, { SEBI_RA_REGISTRATION: 'INH000000000' }]) await withEnv({ RAZORPAY_KEY_ID: 'rzp_live_x', ...extra }, async () => {
      const calls = remote.length;
      const r = await checkout(p, { purpose: 'TOPUP', packId: 't_quick_5' });
      assert.deepEqual([r.status, r.body.error?.code, remote.length - calls], [503, 'NOT_CONFIGURED', 0]);
    });
  });
  it('sells nothing in production without registration', async () => {
    const p = await signUp();
    await withEnv({ NODE_ENV: 'production' }, async () => {
      const r = await checkout(p, { purpose: 'TOPUP', packId: 't_quick_5' });
      assert.deepEqual([r.status, r.body.error?.code], [403, 'REGULATORY_GATE']);
      assert.equal((await getCatalogue()).canBuy, false);
    });
  });
  it('does not sell full report top-ups before registration', async () => {
    const p = await signUp();
    assert.equal((await checkout(p, { purpose: 'TOPUP', packId: 't_deep_2' })).body.error?.code, 'REGULATORY_GATE');
  });
});

it('every balance still equals its entries, and expiry keeps it that way', async () => {
  const p = await signUp();
  await db.creditGrant.create({ data: { userId: p.id, unit: 'QUICK', amount: 7, remaining: 7, source: 'TOPUP', idempotencyKey: `x:${p.id}`, expiresAt: new Date(Date.now() - 1000) } });
  assert.deepEqual(await reconcileLedger(), []);
  const result = await runBillingMaintenance();
  assert.ok(result.grantsExpired >= 1);
  assert.equal(result.mismatches, 0);
  const grant = await db.creditGrant.create({ data: { userId: p.id, unit: 'QUICK', amount: 3, remaining: 2, source: 'TOPUP', idempotencyKey: `bad:${p.id}` } });
  assert.deepEqual((await reconcileLedger()).filter((m) => m.grantId === grant.id), [{ grantId: grant.id, remaining: 2, expected: 3 }]);
  await db.creditGrant.delete({ where: { id: grant.id } });
});
