import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { blockNetwork, call, closeDb, seedCatalogue, signUp, type Person } from './auth.support.ts';
import { billingService, cancelEverythingNow } from '@/server/billing';
import { db } from '@/server/db';
import * as checkoutRoute from '@/app/api/billing/checkout/route';
import * as webhookRoute from '@/app/api/billing/webhook/route';

/** Regressions from the independent review: what was true at checkout must still be true when the money arrives. */
const DAY = 86_400_000;
const cancelled: string[] = [];
let onCancel: (id: string) => Response | null = () => null;
const newId = () => randomUUID().replace(/-/g, '').slice(0, 14);
before(async () => {
  await seedCatalogue();
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    const id = /subscriptions\/([^/]+)\/cancel$/.exec(pathname)?.[1];
    if (id) { const special = onCancel(id); if (special) return special; cancelled.push(id); return Response.json({ id }); }
    const body = JSON.parse(String(init?.body)) as { amount?: number; currency?: string };
    return Response.json(pathname === '/v1/orders' ? { id: `order_${newId()}`, amount: body.amount, currency: body.currency } : { id: `sub_${newId()}` });
  }) as typeof fetch;
});
after(async () => { blockNetwork(); await closeDb(); });

interface Session { paymentId: string; orderId: string; subscriptionId: string; amountMinor: number }
const tryCheckout = (p: Person, priceId: string) => call(checkoutRoute.POST, p.browser.request('/x', 'POST', { purpose: 'SUBSCRIPTION', priceId, idempotencyKey: randomUUID() }));
const checkout = async (p: Person, priceId: string) => { const r = await tryCheckout(p, priceId); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body as unknown as Session; };
const send = async (event: string, payload: object, id = `evt_${randomUUID()}`) => {
  const raw = JSON.stringify({ event, payload });
  const headers = { 'x-razorpay-signature': createHmac('sha256', 'fixture-webhook-secret').update(raw).digest('hex'), 'x-razorpay-event-id': id };
  return { id, ...(await call(webhookRoute.POST, new Request('http://localhost:3000/x', { method: 'POST', body: raw, headers }))) };
};
const pay = (s: Session) => send('payment.captured', { payment: { entity: { id: `pay_${randomUUID()}`, order_id: s.orderId, amount: s.amountMinor, currency: 'INR', status: 'captured' } } });
const charge = (subscriptionId: string, fromDays = 0) => { const from = Math.floor(Date.now() / 1000) + fromDays * 86_400; return send('subscription.charged', { subscription: { entity: { id: subscriptionId, current_start: from, current_end: from + 30 * 86_400 } }, payment: { entity: { id: `pay_${randomUUID()}`, amount: 12_000, currency: 'INR', status: 'captured' } } }); };
/** Moves the only plan so that it ends `days` from now. */
const endsIn = (p: Person, days: number) => db.subscription.updateMany({ where: { userId: p.id, status: 'ACTIVE' }, data: { currentPeriodStart: new Date(Date.now() + (days - 365) * DAY), currentPeriodEnd: new Date(Date.now() + days * DAY) } });
const live = (p: Person) => db.subscription.findMany({ where: { userId: p.id, status: 'ACTIVE' }, orderBy: { currentPeriodStart: 'asc' } });
async function assertHeld(p: Person, s: { paymentId?: string }, event: { id: string; body: Record<string, unknown> }) {
  assert.equal(event.body.status, 'held');
  assert.equal((await db.webhookEvent.findUniqueOrThrow({ where: { id: event.id } })).processedAt, null, 'staff can see it');
  if (s.paymentId) assert.equal((await db.payment.findUniqueOrThrow({ where: { id: s.paymentId } })).status, 'HELD');
  assert.equal(await db.notification.count({ where: { userId: p.id, type: 'BILLING', severity: 'ACTION' } }), 1, 'the person is told');
}

describe('plan changes are checked again when the money arrives', () => {
  it('two renewals paid: the first is queued after the current year, the second is held, no year is lost', async () => {
    const p = await signUp();
    await pay(await checkout(p, 't_plus_y'));
    await endsIn(p, 20);
    const [a, b] = [await checkout(p, 't_plus_y'), await checkout(p, 't_plus_y')];
    // The earlier order is replaced, but if it is paid first and nothing else has changed, it is honoured.
    assert.equal((await pay(a)).body.status, 'applied');
    await assertHeld(p, b, await pay(b));
    const plans = await live(p);
    assert.equal(plans.length, 2);
    assert.equal(plans[1].currentPeriodStart!.getTime(), plans[0].currentPeriodEnd!.getTime());
  });

  it('keeps one open plan checkout and refuses to reuse the replaced one', async () => {
    const p = await signUp();
    const idempotencyKey = randomUUID();
    const again = () => call(checkoutRoute.POST, p.browser.request('/x', 'POST', { purpose: 'SUBSCRIPTION', priceId: 't_plus_y', idempotencyKey }));
    await again();
    await Promise.all([checkout(p, 't_pro_y'), checkout(p, 't_plus_y'), checkout(p, 't_pro_y')]);
    assert.equal(await db.payment.count({ where: { userId: p.id, status: 'CREATED' } }), 1);
    assert.equal((await again()).status, 409);
  });

  it('gives the credit for unused time once', async () => {
    const p = await signUp();
    await pay(await checkout(p, 't_plus_y'));
    const [a, b] = [await checkout(p, 't_pro_y'), await checkout(p, 't_pro_y')];
    assert.ok(a.amountMinor < 250_000 && b.amountMinor < 250_000);
    await pay(a);
    await assertHeld(p, b, await pay(b));
    assert.deepEqual((await live(p)).map((s) => s.planId), ['pro']);
  });

  it('holds a credited price when the plan the credit came from is gone', async () => {
    const p = await signUp();
    await pay(await checkout(p, 't_plus_y'));
    const s = await checkout(p, 't_pro_y');
    await db.subscription.updateMany({ where: { userId: p.id }, data: { status: 'EXPIRED', cancelAtPeriodEnd: true, currentPeriodEnd: new Date() } });
    await assertHeld(p, s, await pay(s));
    assert.equal((await billingService.getAllowance(p.id)).planId, 'free');
  });

  it('never moves someone down because an old order was paid late', async () => {
    const p = await signUp();
    const small = await checkout(p, 't_plus_y');
    await pay(await checkout(p, 't_pro_y'));
    await assertHeld(p, small, await pay(small));
    assert.equal((await billingService.getAllowance(p.id)).planId, 'pro');
    // Refunding a held payment takes nothing else away.
    const held = await db.payment.findUniqueOrThrow({ where: { id: small.paymentId } });
    assert.equal((await send('refund.processed', { refund: { entity: { id: 'r', payment_id: held.razorpayPaymentId, amount: held.amountMinor } } })).body.status, 'applied');
    assert.equal((await billingService.getAllowance(p.id)).planId, 'pro');
  });

  it('does not start monthly billing over paid yearly days', async () => {
    const p = await signUp();
    const monthly = await checkout(p, 't_plus_m');
    await pay(await checkout(p, 't_plus_y'));
    await endsIn(p, 25);
    const refused = await tryCheckout(p, 't_plus_m');
    assert.equal(refused.status, 409);
    assert.match(refused.body.error!.message, /yearly/);
    // The monthly checkout opened earlier goes through at the gateway anyway.
    await assertHeld(p, monthly, await charge(monthly.subscriptionId));
    assert.ok(cancelled.includes(monthly.subscriptionId), 'the unwanted subscription is stopped');
    const plans = await live(p);
    assert.equal(plans.length, 1);
    assert.ok(plans[0].currentPeriodEnd!.getTime() > Date.now() + 24 * DAY);
  });

  it('does not bring back a replaced monthly plan when it is charged again', async () => {
    const p = await signUp();
    const monthly = await checkout(p, 't_plus_m');
    assert.equal((await charge(monthly.subscriptionId)).body.status, 'applied');
    await pay(await checkout(p, 't_pro_y'));
    const late = await charge(monthly.subscriptionId, 30);
    assert.equal(late.body.status, 'held');
    assert.deepEqual((await live(p)).map((s) => s.planId), ['pro']);
  });

  it('two different orders paid at the same moment apply once', async () => {
    const p = await signUp();
    const [a, b] = [await checkout(p, 't_plus_y'), await checkout(p, 't_plus_y')];
    const results = await Promise.all([pay(a), pay(b)]);
    assert.deepEqual(results.map((r) => r.body.status).sort(), ['applied', 'held']);
    assert.equal((await live(p)).length, 1);
  });
});

describe('stopping several subscriptions', () => {
  it('remembers each one that was stopped, and accepts one that was already over', async () => {
    const p = await signUp();
    const ids = [newId(), newId(), newId()].map((x) => `sub_${x}`);
    for (const razorpayId of ids) await db.subscription.create({ data: { userId: p.id, planId: 'plus', priceId: 't_plus_m', status: 'ACTIVE', razorpayId, currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + DAY) } });
    const done = new Set<string>();
    let outage = true;
    onCancel = (id) => {
      if (done.has(id)) return Response.json({ error: { description: 'Subscription is not cancellable in cancelled status.' } }, { status: 400 });
      if (done.size === 1 && outage) return Response.json({}, { status: 502 });
      done.add(id);
      return Response.json({ id });
    };
    try {
      await assert.rejects(cancelEverythingNow(p.id));
      assert.equal(await db.subscription.count({ where: { userId: p.id, status: 'CANCELLED' } }), 1);
      // Someone also cancelled one in the gateway's own dashboard.
      done.add((await db.subscription.findFirstOrThrow({ where: { userId: p.id, status: 'ACTIVE' } })).razorpayId!);
      outage = false;
      await cancelEverythingNow(p.id);
      assert.equal(await db.subscription.count({ where: { userId: p.id, status: 'CANCELLED' } }), 3);
      assert.equal(done.size, 3);
    } finally { onCancel = () => null; }
  });
  it('still stops when the gateway refuses for another reason', async () => {
    const p = await signUp();
    await db.subscription.create({ data: { userId: p.id, planId: 'plus', priceId: 't_plus_m', status: 'ACTIVE', razorpayId: `sub_${newId()}` } });
    onCancel = () => Response.json({ error: { description: 'The api key provided is invalid' } }, { status: 400 });
    try { await assert.rejects(cancelEverythingNow(p.id)); } finally { onCancel = () => null; }
  });
});
