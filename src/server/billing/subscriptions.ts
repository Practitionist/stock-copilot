import 'server-only';
import { AppError } from '@/server/lib/errors';
import type { Tx } from '@/server/db';
import { db } from '@/server/db';
import { planChange, type WantedPlan } from './plan-rules';

const DAY_MS = 86_400_000;
/** Auto-renewing plans keep their limits for three days while the gateway collects the next payment. */
export const RENEWAL_GRACE_MS = 3 * DAY_MS;

export async function currentSubscription(tx: Tx | typeof db, userId: string, now = new Date()) {
  const rows = await tx.subscription.findMany({
    where: { userId, status: { in: ['ACTIVE', 'PAST_DUE', 'CANCELLED'] }, currentPeriodStart: { lte: now }, currentPeriodEnd: { gt: new Date(now.getTime() - RENEWAL_GRACE_MS) } },
    include: { plan: true, price: true }, orderBy: [{ plan: { rank: 'desc' } }, { currentPeriodEnd: 'desc' }],
  });
  return rows.find((s) => s.currentPeriodEnd! > now || (s.razorpayId !== null && s.status !== 'CANCELLED')) ?? null;
}

export async function currentPlan(tx: Tx | typeof db, userId: string, now = new Date()) {
  const free = () => tx.plan.findUnique({ where: { id: 'free' } });
  // Outside a transaction both are asked at once. Inside one there is a single connection, so nothing would be saved.
  const [subscription, fallback] = tx === db ? await Promise.all([currentSubscription(tx, userId, now), free()]) : [await currentSubscription(tx, userId, now), null];
  const plan = subscription?.plan ?? fallback ?? (await free());
  if (!plan) throw new AppError('NOT_CONFIGURED', 'Plans are not set up yet. Please try again later.');
  return { subscription, plan };
}

export type CurrentSubscription = NonNullable<Awaited<ReturnType<typeof currentSubscription>>>;

/** What buying this plan would mean right now. Call with the user locked. */
export async function decideChange(tx: Tx, userId: string, wanted: WantedPlan, now: Date) {
  const current = await currentSubscription(tx, userId, now);
  const queued = await tx.subscription.count({ where: { userId, status: 'ACTIVE', currentPeriodStart: { gt: now } } });
  const change = planChange(current && { planId: current.planId, rank: current.plan.rank, endsAt: current.currentPeriodEnd!, renewsAtGateway: current.razorpayId !== null, cancelled: current.cancelAtPeriodEnd }, queued > 0, wanted, now);
  return { current, change };
}

/** The unused share, at a given moment, of the payment that started this plan. Zero when we have no such payment. */
export async function unusedValue(tx: Tx, current: CurrentSubscription, currency: string, at: Date): Promise<number> {
  const paid = await tx.payment.findFirst({ where: { id: current.id.replace(/^sub_/, ''), userId: current.userId, status: 'CAPTURED', currency } });
  const [start, end] = [current.currentPeriodStart!.getTime(), current.currentPeriodEnd!.getTime()];
  return paid ? Math.floor(paid.amountMinor * Math.max(0, Math.min(1, (end - at.getTime()) / (end - start)))) : 0;
}
