import 'server-only';
import type { AllowanceView, UsageRow } from '@/contracts';
import type { UsageUnit } from '@/generated/prisma/client';
import { db, type Tx } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { inTransaction, lockUser } from './lock';
import { calendarMonth, paidMonth } from './periods';
import { FREE_DEEP_TRIAL } from './plan-lines';
import { NOT_COUNTED } from '@/server/thesis/slots';
import { currentPlan } from './subscriptions';

export type Depth = 'quick' | 'deep';
const UNIT: Record<Depth, UsageUnit> = { quick: 'QUICK', deep: 'DEEP' };
export const planGrantPrefix = (subscriptionId: string) => `plan:${subscriptionId}:`;

type Current = Awaited<ReturnType<typeof currentPlan>>;
/** What a person should have been given by now under their plan. */
function grantsDue(userId: string, { subscription, plan }: Current, now: Date) {
  const allowance: [UsageUnit, number][] = [['QUICK', plan.quickPerMonth], ['DEEP', plan.deepPerMonth]];
  let resetsAt: Date | null = null;
  const grants: { userId: string; unit: UsageUnit; amount: number; remaining: number; source: string; idempotencyKey: string; startsAt: Date; expiresAt: Date | null }[] = [];
  if (subscription) {
    const month = paidMonth({ start: subscription.currentPeriodStart!, end: subscription.currentPeriodEnd! }, now);
    if (month) {
      resetsAt = month.end;
      for (const [unit, amount] of allowance) grants.push({ userId, unit, amount, remaining: amount, source: 'PLAN', idempotencyKey: `${planGrantPrefix(subscription.id)}${unit}:${month.start.toISOString()}`, startsAt: month.start, expiresAt: month.end });
    }
  } else {
    const month = calendarMonth(now);
    resetsAt = month.end;
    for (const [unit, amount] of allowance) grants.push({ userId, unit, amount, remaining: amount, source: 'FREE', idempotencyKey: `free:${userId}:${unit}:${month.key}`, startsAt: month.start, expiresAt: month.end });
    grants.push({ userId, unit: 'DEEP', amount: FREE_DEEP_TRIAL, remaining: FREE_DEEP_TRIAL, source: 'FREE', idempotencyKey: `trial:${userId}:DEEP`, startsAt: now, expiresAt: null });
  }
  return { grants: grants.filter((g) => g.amount > 0), resetsAt };
}
/** Issues this month's allowance the first time it is needed. The unique key makes repeats harmless. */
export async function ensureGrants(tx: Tx, userId: string, now: Date) {
  const current = await currentPlan(tx, userId, now);
  const { grants, resetsAt } = grantsDue(userId, current, now);
  await tx.creditGrant.createMany({ data: grants, skipDuplicates: true });
  return { ...current, resetsAt };
}

/** Plan and free allowances first, then top-ups, each soonest to expire first. */
const nextGrant = (tx: Tx, userId: string, unit: UsageUnit, now: Date) => tx.$queryRaw<{ id: string }[]>`
  SELECT id FROM credit_grants
  WHERE user_id = ${userId} AND unit::text = ${unit} AND remaining > 0
    AND starts_at <= ${now} AND (expires_at IS NULL OR expires_at > ${now})
  ORDER BY (source NOT IN ('PLAN', 'FREE')), expires_at NULLS LAST, created_at, id LIMIT 1
  FOR UPDATE`;

export async function debitForRun({ userId, runId, depth }: { userId: string; runId: string; depth: Depth }): Promise<void> {
  await inTransaction(async (tx) => {
    const now = new Date();
    if (!(await lockUser(tx, userId))) throw new AppError('NOT_FOUND', 'This account no longer exists.');
    const earlier = await tx.usageEntry.findFirst({ where: { runId, kind: 'DEBIT' }, select: { userId: true } });
    if (earlier) {
      if (earlier.userId !== userId) throw new AppError('CONFLICT', 'This request was already used by another account.');
      return;
    }
    await ensureGrants(tx, userId, now);
    const [grant] = await nextGrant(tx, userId, UNIT[depth], now);
    if (!grant) throw new AppError('ALLOWANCE_EXHAUSTED', `You have used all your ${depth === 'deep' ? 'full reports' : 'quick answers'}. You can wait for your next allowance, buy a top-up or change plan.`);
    await tx.creditGrant.update({ where: { id: grant.id }, data: { remaining: { decrement: 1 } } });
    await tx.usageEntry.create({ data: { userId, grantId: grant.id, delta: -1, kind: 'DEBIT', runId, idempotencyKey: `debit:${runId}:${grant.id}`, reason: depth } });
  });
}

/** Puts units back where they came from. A run that was never charged, or already refunded, is left alone. */
export async function refundRun(runId: string, reason: string): Promise<void> {
  const owner = await db.usageEntry.findFirst({ where: { runId, kind: 'DEBIT' }, select: { userId: true } });
  if (!owner) return;
  await inTransaction(async (tx) => {
    if (!(await lockUser(tx, owner.userId))) return;
    const debits = await tx.usageEntry.findMany({ where: { runId, kind: 'DEBIT' } });
    for (const debit of debits) {
      const { count } = await tx.usageEntry.createMany({ data: [{ userId: debit.userId, grantId: debit.grantId, delta: -debit.delta, kind: 'REFUND', runId, idempotencyKey: `refund:${debit.id}`, reason: reason.slice(0, 200) }], skipDuplicates: true });
      if (count === 1) await tx.creditGrant.update({ where: { id: debit.grantId }, data: { remaining: { increment: -debit.delta } } });
    }
  });
}

/** Ends what is left of the matching grants (expiry or refund), with a ledger entry for each. Call with the user locked. */
export async function expireRemaining(tx: Tx, where: { id: string } | { idempotencyKey: string | { startsWith: string } }, reason: string) {
  const grants = await tx.creditGrant.findMany({ where: { ...where, remaining: { gt: 0 } } });
  for (const g of grants) {
    await tx.usageEntry.create({ data: { userId: g.userId, grantId: g.id, delta: -g.remaining, kind: 'EXPIRE', idempotencyKey: `expire:${g.id}:${reason}`, reason } });
    await tx.creditGrant.update({ where: { id: g.id }, data: { remaining: 0 } });
  }
}

export async function getAllowance(userId: string): Promise<AllowanceView> {
  // Every signed-in page shows this, so it reads side by side and writes only on the first visit of a period.
  const now = new Date();
  const inForce = (at: Date) => db.creditGrant.findMany({ where: { userId, startsAt: { lte: at }, OR: [{ expiresAt: null }, { expiresAt: { gt: at } }] }, select: { unit: true, amount: true, remaining: true, idempotencyKey: true } });
  const [current, held, used] = await Promise.all([currentPlan(db, userId, now), inForce(now), countTheses(db, userId)]);
  const { subscription, plan } = current;
  const { grants, resetsAt } = grantsDue(userId, current, now);
  const have = new Set(held.map((g) => g.idempotencyKey));
  const missing = grants.filter((g) => !have.has(g.idempotencyKey));
  if (missing.length > 0) await db.creditGrant.createMany({ data: missing, skipDuplicates: true });
  // Read again as of later: another tab may have issued them a moment after this one began.
  const rows = missing.length > 0 ? await inForce(new Date()) : held;
  const sum = (unit: UsageUnit) => rows.filter((r) => r.unit === unit).reduce((t, r) => ({ remaining: t.remaining + r.remaining, total: t.total + r.amount }), { remaining: 0, total: 0 });
  return {
    quick: sum('QUICK'), deep: sum('DEEP'),
    resetsAt: resetsAt?.toISOString() ?? null, planId: plan.id as AllowanceView['planId'], status: subscription?.status ?? 'FREE', cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
    theses: { used, limit: plan.thesisLimit },
  };
}

const countTheses = (tx: Tx | typeof db, userId: string) => tx.thesis.count({ where: { userId, status: { notIn: [...NOT_COUNTED] } } });

export async function assertThesisSlot(userId: string): Promise<void> {
  const [{ plan }, used] = await Promise.all([currentPlan(db, userId), countTheses(db, userId)]);
  if (used >= plan.thesisLimit) throw new AppError('PLAN_LIMIT', `Your plan tracks up to ${plan.thesisLimit} theses. Archive one, or change plan to add more.`, { used, limit: plan.thesisLimit });
}

const describe = (e: { kind: string; delta: number; reason: string | null }) => {
  const what = e.reason === 'deep' ? 'Full report' : 'Quick answer';
  switch (e.kind) {
    case 'DEBIT': return what;
    case 'REFUND': return 'Returned to your allowance';
    case 'EXPIRE': return e.reason === 'refund' ? 'Removed after a payment refund' : 'Unused allowance expired';
    default: return e.delta > 0 ? 'Added by support' : 'Adjusted by support';
  }
};
export async function listUsage(userId: string, cursor?: string, take = 50): Promise<{ rows: UsageRow[]; nextCursor: string | null }> {
  // The cursor is looked up with the owner, so another person's entry id cannot be used.
  const from = cursor ? await db.usageEntry.findFirst({ where: { id: cursor, userId }, select: { id: true } }) : null;
  const rows = await db.usageEntry.findMany({ where: { userId }, include: { grant: { select: { unit: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: take + 1, ...(from ? { cursor: from, skip: 1 } : {}) });
  const page = rows.slice(0, take);
  return {
    rows: page.map((r) => ({ id: r.id, delta: r.delta, unit: r.grant.unit, kind: r.kind, description: describe(r), runId: r.runId, createdAt: r.createdAt.toISOString() })),
    nextCursor: rows.length > take ? page[page.length - 1].id : null,
  };
}
