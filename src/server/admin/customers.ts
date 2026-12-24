import 'server-only';
import type { AllowanceView } from '@/contracts';
import type { Prisma } from '@/generated/prisma/client';
import { billingService } from '@/server/billing';
import { inTransaction, lockUser } from '@/server/billing/lock';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { likeEscape } from '@/server/lib/like';
import { audit } from './audit';
import { maskEmail } from './mask';
import type { AllowanceChange } from './schemas';

export interface CustomerRow { id: string; name: string; email: string; role: string; plan: string; joinedAt: string; runs30d: number }

export async function searchCustomers(q: string, page: number, take = 25): Promise<{ rows: CustomerRow[]; total: number; page: number }> {
  const term = q.trim().slice(0, 100);
  const like = { contains: likeEscape(term), mode: 'insensitive' as const };
  const where: Prisma.UserWhereInput = term ? { OR: [{ id: term }, { name: like }, { email: like }] } : {};
  const now = new Date();
  const [users, total] = await Promise.all([
    db.user.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * take, take,
      select: { id: true, name: true, email: true, role: true, createdAt: true, subscriptions: { where: { status: { in: ['ACTIVE', 'PAST_DUE', 'CANCELLED'] }, currentPeriodStart: { lte: now }, currentPeriodEnd: { gt: now } }, select: { planId: true }, orderBy: { plan: { rank: 'desc' } }, take: 1 }, _count: { select: { aiRuns: { where: { createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } } } } } },
    }),
    db.user.count({ where }),
  ]);
  return { total, page, rows: users.map((u) => ({ id: u.id, name: u.name, email: maskEmail(u.email), role: u.role, plan: u.subscriptions[0]?.planId ?? 'free', joinedAt: u.createdAt.toISOString(), runs30d: u._count.aiRuns })) };
}

export interface CustomerDetail {
  id: string; name: string; email: string; role: string; twoFactorEnabled: boolean; joinedAt: string; allowance: AllowanceView;
  payments: { id: string; purpose: string; amountMinor: number; currency: string; status: string; createdAt: string }[];
  adjustments: { action: string; reason: string | null; meta: unknown; createdAt: string }[];
}
export async function getCustomer(id: string): Promise<CustomerDetail> {
  const user = await db.user.findUnique({ where: { id }, include: { payments: { orderBy: { createdAt: 'desc' }, take: 20 } } });
  if (!user) throw new AppError('NOT_FOUND', 'No customer with that id.');
  const [allowance, adjustments] = await Promise.all([billingService.getAllowance(id), db.auditLog.findMany({ where: { target: id }, orderBy: { createdAt: 'desc' }, take: 20 })]);
  return {
    id: user.id, name: user.name, email: user.email, role: user.role, twoFactorEnabled: user.twoFactorEnabled, joinedAt: user.createdAt.toISOString(), allowance,
    payments: user.payments.map((p) => ({ id: p.id, purpose: p.purpose, amountMinor: p.amountMinor, currency: p.currency, status: p.status, createdAt: p.createdAt.toISOString() })),
    adjustments: adjustments.map((a) => ({ action: a.action, reason: a.reason, meta: a.meta, createdAt: a.createdAt.toISOString() })),
  };
}

/** Adding makes a new grant, valid for a year. Removing takes from what is left, never below zero. */
export async function adjustAllowance(actorId: string, userId: string, { unit, delta, reason, idempotencyKey }: AllowanceChange): Promise<AllowanceView> {
  const key = `admin:${idempotencyKey}`;
  await inTransaction(async (tx) => {
    if (!(await lockUser(tx, userId))) throw new AppError('NOT_FOUND', 'No customer with that id.');
    const done = delta > 0 ? await tx.creditGrant.count({ where: { idempotencyKey: key } }) : await tx.usageEntry.count({ where: { idempotencyKey: { startsWith: `${key}:` } } });
    if (done) return;
    const now = new Date();
    if (delta > 0) {
      await tx.creditGrant.create({ data: { userId, unit, amount: delta, remaining: delta, source: 'ADMIN', idempotencyKey: key, startsAt: now, expiresAt: new Date(now.getTime() + 365 * 86_400_000) } });
    } else {
      let need = -delta;
      const grants = await tx.creditGrant.findMany({ where: { userId, unit, remaining: { gt: 0 }, startsAt: { lte: now }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, orderBy: [{ expiresAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }] });
      for (const g of grants) {
        const take = Math.min(need, g.remaining);
        if (take === 0) break;
        await tx.creditGrant.update({ where: { id: g.id }, data: { remaining: { decrement: take } } });
        await tx.usageEntry.create({ data: { userId, grantId: g.id, delta: -take, kind: 'ADJUST', idempotencyKey: `${key}:${g.id}`, reason: 'support', actorId } });
        need -= take;
      }
      if (need > 0) throw new AppError('CONFLICT', `This customer has only ${-delta - need} left to remove.`);
    }
    await audit(tx, { actorId, action: 'allowance.adjust', target: userId, reason, meta: { unit, delta } });
  });
  return billingService.getAllowance(userId);
}
