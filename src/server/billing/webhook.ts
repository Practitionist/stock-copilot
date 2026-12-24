import 'server-only';
import { Prisma, type Payment, type Subscription } from '@/generated/prisma/client';
import { db, type Tx } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { likeEscape } from '@/server/lib/like';
import { log } from '@/server/lib/log';
import { expireRemaining, planGrantPrefix } from './ledger';
import { inTransaction, lockUser } from './lock';
import { addMonths } from './periods';
import { cancelRemoteSubscription, verifySignature, webhookSchema, type WebhookBody } from './razorpay';
import { decideChange, unusedValue } from './subscriptions';

/** note: finished, nothing granted. hold: needs a person, so it stays in the pending list. */
type Outcome = { result: 'applied' | 'ignored' | 'held'; note?: string; stopRemote?: string };
const applied: Outcome = { result: 'applied' };
const ignored = (note: string): Outcome => ({ result: 'ignored', note });
const held = (note: string): Outcome => ({ result: 'held', note });
/** The event refers to something we have not seen yet. Failing makes Razorpay send it again later. */
class NotReadyYet extends Error {}

/** The only code that grants paid access. */
export async function receiveWebhook(rawBody: Buffer, headers: Headers): Promise<{ status: Outcome['result'] | 'duplicate' }> {
  if (!verifySignature(rawBody, headers.get('x-razorpay-signature'))) throw new AppError('FORBIDDEN', 'Signature check failed.');
  const eventId = headers.get('x-razorpay-event-id');
  if (!eventId || eventId.length > 100) throw new AppError('INVALID_INPUT', 'Event id is missing.');
  let json: unknown;
  try { json = JSON.parse(rawBody.toString('utf8')); } catch { throw new AppError('INVALID_INPUT', 'Not valid JSON.'); }
  const parsed = webhookSchema.safeParse(json);
  if (!parsed.success) throw new AppError('INVALID_INPUT', 'Unexpected event shape.');
  await db.webhookEvent.createMany({ data: [{ id: eventId, provider: 'razorpay', type: parsed.data.event, payload: parsed.data as Prisma.InputJsonValue }], skipDuplicates: true });
  return processEvent(eventId);
}

/** Also used by staff to retry a held event. Works from the stored copy. */
export async function processEvent(eventId: string): Promise<{ status: Outcome['result'] | 'duplicate' }> {
  let outcome: Outcome;
  try {
    const done = await inTransaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ processedAt: Date | null; payload: unknown }[]>`SELECT processed_at AS "processedAt", payload FROM webhook_events WHERE id = ${eventId} FOR UPDATE`;
      if (!row) throw new AppError('NOT_FOUND', 'That event does not exist.');
      if (row.processedAt) return null;
      const result = await apply(tx, webhookSchema.parse(row.payload));
      await tx.webhookEvent.update({ where: { id: eventId }, data: { processedAt: result.result === 'held' ? null : new Date(), error: result.note ?? null } });
      return result;
    });
    if (!done) return { status: 'duplicate' };
    outcome = done;
  } catch (error) {
    if (error instanceof AppError) throw error;
    const waiting = error instanceof NotReadyYet;
    await db.webhookEvent.update({ where: { id: eventId }, data: { error: waiting ? error.message : 'processing failed' } }).catch(() => undefined);
    if (!waiting) log.error('billing.webhook_failed', { eventId, message: error instanceof Error ? error.name : 'unknown' });
    throw new AppError('UNAVAILABLE', 'Not processed yet. Send again.');
  }
  if (outcome.result === 'held') log.error('billing.webhook_held', { eventId, note: outcome.note });
  if (outcome.stopRemote) {
    // The new plan already works; a failure here means a double charge next month, so staff must see it.
    await cancelRemoteSubscription(outcome.stopRemote, false).catch(async () => {
      await db.webhookEvent.update({ where: { id: eventId }, data: { processedAt: null, error: [outcome.note, `could not stop subscription ${outcome.stopRemote}`].filter(Boolean).join('; ') } });
      log.error('billing.old_subscription_not_stopped', { eventId });
    });
  }
  return { status: outcome.result };
}

function apply(tx: Tx, body: WebhookBody): Promise<Outcome> | Outcome {
  switch (body.event) {
    case 'payment.captured': case 'order.paid': return orderPaid(tx, body);
    case 'payment.failed': return paymentFailed(tx, body);
    case 'subscription.charged': return subscriptionCharged(tx, body);
    case 'subscription.pending': case 'subscription.halted': return subscriptionPastDue(tx, body);
    case 'subscription.cancelled': case 'subscription.completed': return subscriptionEnded(tx, body);
    case 'refund.processed': case 'payment.refunded': return refunded(tx, body);
    default: return ignored(`not used: ${body.event}`);
  }
}

/** Locks the person, then the payment: the same order as checkout and account deletion, so they cannot block each other. */
async function lockPayment(tx: Tx, where: Prisma.PaymentWhereInput): Promise<Payment | null> {
  const found = await tx.payment.findFirst({ where, select: { id: true, userId: true } });
  if (!found) return null;
  if (found.userId) await lockUser(tx, found.userId);
  await tx.$queryRaw`SELECT id FROM payments WHERE id = ${found.id} FOR UPDATE`;
  return tx.payment.findUnique({ where: { id: found.id } });
}
/** Money we have but cannot use as things stand. Staff see the event, the person sees a notice, and no access changes. */
async function holdMoney(tx: Tx, userId: string, key: string, note: string, stopRemote?: string): Promise<Outcome> {
  await notify(tx, userId, `held:${key}`, 'A payment needs a check', 'We received a payment that we could not apply, because your plan had changed or the amount was different. Your current plan is not affected. Our team will refund it or contact you.', 'ACTION');
  return { ...held(note), stopRemote };
}
const sameMoney = (p: { amount: number; currency: string }, expected: { amountMinor: number; currency: string }) => p.amount === expected.amountMinor && p.currency === expected.currency;

async function orderPaid(tx: Tx, body: WebhookBody): Promise<Outcome> {
  const paid = body.payload.payment?.entity;
  if (!paid) return held('payment missing from event');
  if (!paid.order_id) return ignored('no order');
  const payment = await lockPayment(tx, { razorpayOrderId: paid.order_id });
  // Subscription charges also raise payment.captured, with an order we did not make. subscription.charged handles those.
  if (!payment) return ignored('order is not ours');
  if (payment.status === 'CAPTURED' || payment.status === 'REFUNDED') return ignored(`already ${payment.status.toLowerCase()}`);
  if (paid.status !== 'captured') return held(`payment status is ${paid.status}`);
  if (!sameMoney(paid, payment)) return payment.userId ? holdMoney(tx, payment.userId, payment.id, 'amount or currency does not match our order') : held('amount or currency does not match our order');
  // Read again: the account may have gone while we waited for the lock.
  const { userId } = payment;
  const record = (status: 'CAPTURED' | 'HELD') => tx.payment.update({ where: { id: payment.id }, data: { status, razorpayPaymentId: paid.id } });
  if (!userId) { await record('HELD'); return held('account was erased before payment; refund needed'); }
  const problem = payment.purpose === 'TOPUP' ? await grantTopup(tx, payment, userId) : await startYear(tx, payment, userId);
  if ('note' in problem) { await record('HELD'); return holdMoney(tx, userId, payment.id, problem.note); }
  await record('CAPTURED');
  await notify(tx, userId, payment.id, 'Payment received', payment.purpose === 'TOPUP' ? 'Your top-up is ready to use.' : problem.startsLater ? 'Your plan is renewed. The new year starts when this one ends.' : 'Your plan is active.');
  return { ...applied, stopRemote: problem.stopRemote };
}
/** Either it worked, or the reason it cannot. */
type Granted = { stopRemote?: string; startsLater?: boolean } | { note: string };

async function grantTopup(tx: Tx, payment: Payment, userId: string): Promise<Granted> {
  const pack = await tx.topupPack.findUnique({ where: { id: payment.refId } });
  if (!pack) return { note: 'top-up pack no longer exists' };
  await tx.creditGrant.createMany({ data: [{ userId, unit: pack.unit, amount: pack.quantity, remaining: pack.quantity, source: 'TOPUP', idempotencyKey: `topup:${payment.id}`, expiresAt: new Date(Date.now() + pack.validDays * 86_400_000) }], skipDuplicates: true });
  return {};
}

/** One rupee either way: the credit was worked out a moment before the payment row was saved. */
const CREDIT_TOLERANCE = 100;
async function startYear(tx: Tx, payment: Payment, userId: string): Promise<Granted> {
  const price = await tx.planPrice.findUnique({ where: { id: payment.refId }, include: { plan: true } });
  if (!price) return { note: 'price no longer exists' };
  const { current, change } = await decideChange(tx, userId, { planId: price.planId, rank: price.plan.rank, interval: price.interval }, new Date());
  if (!change.ok) return { note: `plan changed since checkout: ${change.message}` };
  // Paid less than the list price: the plan that gave the credit must still be here to give it up.
  // A price raised between checkout and payment also ends up here, for a person to decide.
  const creditUsed = price.amountMinor - payment.amountMinor;
  if (creditUsed > 0 && !(change.kind === 'upgrade' && (await unusedValue(tx, current!, payment.currency, payment.createdAt)) + CREDIT_TOLERANCE >= creditUsed)) return { note: 'the credit taken off this price is no longer available' };
  await tx.subscription.create({ data: { id: `sub_${payment.id}`, userId, planId: price.planId, priceId: price.id, status: 'ACTIVE', currentPeriodStart: change.startsAt, currentPeriodEnd: addMonths(change.startsAt, 12) } });
  return { startsLater: change.kind === 'renewal', stopRemote: change.kind === 'upgrade' ? await replace(tx, current) : undefined };
}

/** An upgrade ends the old plan now. What is left of this month's allowance stays usable until it expires. */
async function replace(tx: Tx, old: Subscription | null): Promise<string | undefined> {
  if (!old) return undefined;
  await tx.subscription.update({ where: { id: old.id }, data: { status: 'EXPIRED', cancelAtPeriodEnd: true, currentPeriodEnd: new Date() } });
  return old.razorpayId && !old.cancelAtPeriodEnd ? old.razorpayId : undefined;
}

async function subscriptionCharged(tx: Tx, body: WebhookBody): Promise<Outcome> {
  const remote = body.payload.subscription?.entity;
  const paid = body.payload.payment?.entity;
  if (!remote || !paid || !remote.current_start || !remote.current_end) return held('subscription period or payment missing from event');
  const sub = await tx.subscription.findUnique({ where: { razorpayId: remote.id } });
  if (!sub) throw new NotReadyYet('subscription not known yet');
  await lockUser(tx, sub.userId);
  const seen = await lockPayment(tx, { razorpayPaymentId: paid.id });
  if (seen && seen.status !== 'HELD') return ignored(`already ${seen.status.toLowerCase()}`);
  // What was agreed at checkout, not today's list price.
  const first = await lockPayment(tx, { id: sub.id.replace(/^sub_/, '') });
  if (!first) return held('no checkout on record for this subscription');
  if (paid.status !== 'captured') return held(`payment status is ${paid.status}`);
  if (!sameMoney(paid, first)) return holdMoney(tx, sub.userId, paid.id, 'amount or currency does not match our plan price');
  const record = async (status: 'CAPTURED' | 'HELD') => {
    const row = seen ?? (first.razorpayPaymentId === null && first.status !== 'REFUNDED' ? first : null);
    if (row) await tx.payment.update({ where: { id: row.id }, data: { status, razorpayPaymentId: paid.id } });
    else await tx.payment.create({ data: { userId: sub.userId, purpose: 'SUBSCRIPTION', refId: sub.priceId, razorpayPaymentId: paid.id, amountMinor: paid.amount, currency: paid.currency, status } });
  };

  if (sub.status === 'EXPIRED' && sub.cancelAtPeriodEnd) { await record('HELD'); return holdMoney(tx, sub.userId, paid.id, 'charged after this subscription was replaced or refunded', remote.id); }
  const [start, end] = [new Date(remote.current_start * 1000), new Date(remote.current_end * 1000)];
  // An older charge arriving late must not pull the period back.
  if (sub.currentPeriodEnd && end <= sub.currentPeriodEnd) { await record('CAPTURED'); return ignored('older period; payment recorded'); }

  let stopRemote: string | undefined;
  if (!sub.currentPeriodEnd) {
    const plan = await tx.plan.findUniqueOrThrow({ where: { id: sub.planId } });
    const { current, change } = await decideChange(tx, sub.userId, { planId: sub.planId, rank: plan.rank, interval: 'MONTH' }, new Date());
    if (!change.ok) {
      await record('HELD');
      await tx.subscription.update({ where: { id: sub.id }, data: { status: 'CANCELLED', cancelAtPeriodEnd: true } });
      return holdMoney(tx, sub.userId, paid.id, `plan changed since checkout: ${change.message}`, remote.id);
    }
    stopRemote = await replace(tx, current);
  }
  await record('CAPTURED');
  await tx.subscription.update({ where: { id: sub.id }, data: { currentPeriodStart: start, currentPeriodEnd: end, status: sub.status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE' } });
  await notify(tx, sub.userId, paid.id, 'Payment received', 'Your plan is active.');
  return { ...applied, stopRemote };
}

async function subscriptionPastDue(tx: Tx, body: WebhookBody): Promise<Outcome> {
  const id = body.payload.subscription?.entity.id;
  // A late "pending" notice must not undo a renewal that has since been paid.
  const { count } = await tx.subscription.updateMany({ where: { razorpayId: id ?? '', status: 'ACTIVE', currentPeriodEnd: { lte: new Date() } }, data: { status: 'PAST_DUE' } });
  return count ? applied : ignored('no unpaid period');
}

async function subscriptionEnded(tx: Tx, body: WebhookBody): Promise<Outcome> {
  const id = body.payload.subscription?.entity.id;
  const { count } = await tx.subscription.updateMany({ where: { razorpayId: id ?? '', status: { not: 'EXPIRED' } }, data: { status: 'CANCELLED', cancelAtPeriodEnd: true } });
  return count ? applied : ignored('subscription is not ours or already closed');
}

async function paymentFailed(tx: Tx, body: WebhookBody): Promise<Outcome> {
  const order = body.payload.payment?.entity.order_id;
  if (!order) return ignored('no order');
  const { count } = await tx.payment.updateMany({ where: { razorpayOrderId: order, status: { in: ['CREATED', 'SUPERSEDED'] } }, data: { status: 'FAILED' } });
  return count ? applied : ignored('nothing waiting on this order');
}

async function refunded(tx: Tx, body: WebhookBody): Promise<Outcome> {
  const refund = body.payload.refund?.entity;
  const paid = body.payload.payment?.entity;
  const remoteId = refund?.payment_id ?? paid?.id;
  if (!remoteId) return held('payment missing from event');
  const payment = await lockPayment(tx, { OR: [{ razorpayPaymentId: remoteId }, ...(paid?.order_id ? [{ razorpayOrderId: paid.order_id }] : [])] });
  if (!payment) throw new NotReadyYet('payment not known yet');
  if (payment.status === 'REFUNDED') return ignored('already refunded');
  const total = Math.max(paid?.amount_refunded ?? 0, refund?.amount ?? 0);
  if (total < payment.amountMinor) return held('partial refund: decide by hand what to take back');
  // If the capture has not arrived yet, this status stops it granting anything later.
  await tx.payment.update({ where: { id: payment.id }, data: { status: 'REFUNDED', razorpayPaymentId: remoteId } });
  if (!payment.userId || payment.status !== 'CAPTURED') return applied;
  if (payment.purpose === 'TOPUP') { await expireRemaining(tx, { idempotencyKey: `topup:${payment.id}` }, 'refund'); return applied; }
  const newer = await tx.payment.findFirst({ where: { userId: payment.userId, purpose: 'SUBSCRIPTION', refId: payment.refId, status: 'CAPTURED', razorpayOrderId: null, createdAt: { gt: payment.createdAt } } });
  const sub = await tx.subscription.findUnique({ where: { id: `sub_${payment.id}` } })
    ?? await tx.subscription.findFirst({ where: { userId: payment.userId, priceId: payment.refId, razorpayId: { not: null } }, orderBy: { currentPeriodEnd: 'desc' } });
  if (!sub || (sub.razorpayId && newer)) return applied; // an earlier month was refunded; the current one is still paid
  await expireRemaining(tx, { idempotencyKey: { startsWith: likeEscape(planGrantPrefix(sub.id)) } }, 'refund');
  await tx.subscription.update({ where: { id: sub.id }, data: { status: 'EXPIRED', cancelAtPeriodEnd: true, currentPeriodEnd: new Date() } });
  return { ...applied, stopRemote: sub.razorpayId && !sub.cancelAtPeriodEnd ? sub.razorpayId : undefined };
}

const notify = (tx: Tx, userId: string, key: string, title: string, body: string, severity: 'INFO' | 'ACTION' = 'INFO') =>
  tx.notification.createMany({ data: [{ userId, type: 'BILLING', title, body, severity, href: '/billing', dedupeKey: `billing:${key}` }], skipDuplicates: true });
