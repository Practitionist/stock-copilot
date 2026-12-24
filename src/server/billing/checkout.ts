import 'server-only';
import { createHash } from 'node:crypto';
import type { CheckoutRequest, CheckoutSession } from '@/contracts';
import type { Payment } from '@/generated/prisma/client';
import { db, type Tx } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { policy } from '@/server/policy';
import { inTransaction, lockUser } from './lock';
import { cancelRemoteSubscription, createOrder, createSubscription, razorpayKey } from './razorpay';
import { currentSubscription, decideChange, unusedValue } from './subscriptions';

interface Quote { refId: string; amountMinor: number; currency: string; razorpayPlanId: string | null; planId: string | null }

export async function createCheckout(userId: string, request: CheckoutRequest): Promise<CheckoutSession> {
  if (!policy().canSellPlans) throw new AppError('REGULATORY_GATE', 'We are not taking payments yet. Everything on the free plan stays free.');
  const { keyId, testMode } = razorpayKey();
  // Derived from the browser's key, so a double click finds the first attempt instead of making a second.
  const paymentId = `pay_${createHash('sha256').update(`${userId}:${request.idempotencyKey}`).digest('hex').slice(0, 32)}`;
  const refId = request.purpose === 'TOPUP' ? request.packId : request.priceId;

  const opened = await inTransaction(async (tx) => {
    await lockUser(tx, userId);
    const existing = await tx.payment.findUnique({ where: { id: paymentId } });
    if (existing && (existing.refId !== refId || existing.purpose !== request.purpose || existing.status !== 'CREATED')) throw new AppError('CONFLICT', 'This checkout was already used or replaced by a newer one. Please start again.');
    const quote = request.purpose === 'TOPUP' ? await quoteTopup(tx, refId) : await quotePlan(tx, userId, refId);
    const replaced = request.purpose === 'SUBSCRIPTION' ? await replaceOpenCheckouts(tx, userId, paymentId) : [];
    const payment = existing ?? await tx.payment.create({ data: { id: paymentId, userId, purpose: request.purpose, refId, amountMinor: quote.amountMinor, currency: quote.currency } });
    return { payment, quote, replaced };
  });
  let { payment } = opened;
  // Best effort: nobody has approved these yet, and a charge on one is checked again before it counts.
  for (const id of opened.replaced) await cancelRemoteSubscription(id, false).catch(() => log.warn('billing.replaced_checkout_not_cancelled'));

  const session = { paymentId, keyId, amountMinor: payment.amountMinor, currency: payment.currency, testMode };
  if (opened.quote.razorpayPlanId) return { ...session, orderId: null, subscriptionId: await remoteSubscription(userId, payment, opened.quote) };
  if (!payment.razorpayOrderId) {
    const order = await createOrder({ amountMinor: payment.amountMinor, currency: payment.currency, paymentId });
    if (order.amount !== payment.amountMinor || order.currency !== payment.currency) throw new AppError('UNAVAILABLE', 'The payment service returned a different amount, so we stopped. Nothing was charged.');
    // Two requests can race here. Keep the first order; the other is never shown to anyone.
    await db.payment.updateMany({ where: { id: paymentId, razorpayOrderId: null }, data: { razorpayOrderId: order.id } });
    payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
  }
  return { ...session, orderId: payment.razorpayOrderId, subscriptionId: null };
}

/** One open plan checkout per person. Returns gateway subscriptions that nobody should approve any more. */
async function replaceOpenCheckouts(tx: Tx, userId: string, keep: string): Promise<string[]> {
  await tx.payment.updateMany({ where: { userId, purpose: 'SUBSCRIPTION', status: 'CREATED', id: { not: keep } }, data: { status: 'SUPERSEDED' } });
  const waiting = await tx.subscription.findMany({ where: { userId, status: 'PENDING', razorpayId: { not: null }, id: { not: `sub_${keep}` } }, select: { id: true, razorpayId: true } });
  await tx.subscription.updateMany({ where: { id: { in: waiting.map((s) => s.id) } }, data: { status: 'CANCELLED', cancelAtPeriodEnd: true } });
  return waiting.map((s) => s.razorpayId!);
}

async function remoteSubscription(userId: string, payment: Payment, quote: Quote): Promise<string> {
  const id = `sub_${payment.id}`;
  const existing = await db.subscription.findUnique({ where: { id } });
  if (existing?.razorpayId) return existing.razorpayId;
  const remote = await createSubscription({ planId: quote.razorpayPlanId!, paymentId: payment.id });
  const row = await db.subscription.upsert({ where: { id }, update: {}, create: { id, userId, planId: quote.planId!, priceId: payment.refId, razorpayId: remote.id } });
  return row.razorpayId!;
}

async function quoteTopup(tx: Tx, packId: string): Promise<Quote> {
  const pack = await tx.topupPack.findFirst({ where: { id: packId, active: true } });
  if (!pack) throw new AppError('NOT_FOUND', 'That top-up is no longer available.');
  if (pack.unit === 'DEEP' && !policy().canChargeForDeepMemo) throw new AppError('REGULATORY_GATE', 'Full report top-ups are not on sale yet.');
  return { refId: pack.id, amountMinor: pack.amountMinor, currency: pack.currency, razorpayPlanId: null, planId: null };
}

async function quotePlan(tx: Tx, userId: string, priceId: string): Promise<Quote> {
  const price = await tx.planPrice.findFirst({ where: { id: priceId, active: true, amountMinor: { gt: 0 }, plan: { active: true } }, include: { plan: true } });
  if (!price) throw new AppError('NOT_FOUND', 'That plan is no longer available.');
  const now = new Date();
  const { current, change } = await decideChange(tx, userId, { planId: price.planId, rank: price.plan.rank, interval: price.interval }, now);
  if (!change.ok) throw new AppError('CONFLICT', change.message);
  if (price.interval === 'MONTH' && !price.razorpayPlanId) throw new AppError('NOT_CONFIGURED', 'Monthly billing is not switched on yet. You can choose the yearly plan. Nothing was charged.');
  // On an upgrade to a yearly plan, the unused share of what was paid for the current period comes off the price.
  const credit = change.kind === 'upgrade' && price.interval === 'YEAR' ? await unusedValue(tx, current!, price.currency, now) : 0;
  return { refId: price.id, amountMinor: Math.max(100, price.amountMinor - credit), currency: price.currency, razorpayPlanId: price.interval === 'MONTH' ? price.razorpayPlanId : null, planId: price.planId };
}

/** Stops renewal. The plan stays usable until the period already paid for ends. */
export async function cancelSubscription(userId: string): Promise<{ accessUntil: string }> {
  const current = await currentSubscription(db, userId);
  if (!current) throw new AppError('NOT_FOUND', 'You do not have a paid plan to cancel.');
  if (!current.cancelAtPeriodEnd) {
    if (current.razorpayId) await cancelRemoteSubscription(current.razorpayId, true);
    await db.subscription.update({ where: { id: current.id }, data: { cancelAtPeriodEnd: true, ...(current.razorpayId ? {} : { status: 'CANCELLED' }) } });
  }
  return { accessUntil: current.currentPeriodEnd!.toISOString() };
}

/**
 * Before an account is erased: nothing may keep charging the person. Throws if the gateway cannot confirm.
 * Each one is saved as soon as it is stopped, so trying again continues where the last attempt failed.
 */
export async function cancelEverythingNow(userId: string): Promise<number> {
  // EXPIRED is included because stopping a replaced subscription may have failed at the time.
  const open = await db.subscription.findMany({ where: { userId, status: { in: ['PENDING', 'ACTIVE', 'PAST_DUE', 'EXPIRED'] } }, orderBy: { createdAt: 'asc' } });
  for (const s of open) {
    if (s.razorpayId) await cancelRemoteSubscription(s.razorpayId, false);
    await db.subscription.updateMany({ where: { id: s.id }, data: { status: 'CANCELLED', cancelAtPeriodEnd: true } });
  }
  return open.filter((s) => s.status !== 'EXPIRED').length;
}
