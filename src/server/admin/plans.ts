import 'server-only';
import type { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { audit } from './audit';
import type { packSchema, planSchema, priceSchema } from './schemas';

/** Everything, including what is switched off, with the gateway ids that customers never see. */
export async function listAllPlans() {
  const [plans, packs] = await Promise.all([db.plan.findMany({ include: { prices: { orderBy: [{ currency: 'asc' }, { interval: 'asc' }] } }, orderBy: { rank: 'asc' } }), db.topupPack.findMany({ orderBy: [{ unit: 'asc' }, { quantity: 'asc' }] })]);
  return { plans, packs };
}
/** Only the fields that changed, before and after. */
function changes(before: Record<string, unknown>, input: Record<string, unknown>): Prisma.InputJsonObject {
  const changed = Object.entries(input).filter(([k, v]) => v !== undefined && JSON.stringify(before[k]) !== JSON.stringify(v));
  return Object.fromEntries(changed.map(([k, v]) => [k, { from: before[k] ?? null, to: v }])) as Prisma.InputJsonObject;
}

export async function updatePlan(actorId: string, id: string, { reason, ...input }: z.infer<typeof planSchema>) {
  return db.$transaction(async (tx) => {
    const before = await tx.plan.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'No plan with that id.');
    if (id === 'free' && input.active === false) throw new AppError('CONFLICT', 'The free plan cannot be switched off.');
    const plan = await tx.plan.update({ where: { id }, data: input });
    await audit(tx, { actorId, action: 'plan.update', target: id, reason, meta: changes(before, input) });
    return { plan };
  });
}

/** Changing a monthly amount drops the gateway plan, because that plan would keep charging the old amount. */
export async function updatePrice(actorId: string, id: string, { reason, ...input }: z.infer<typeof priceSchema>) {
  return db.$transaction(async (tx) => {
    const before = await tx.planPrice.findUnique({ where: { id } });
    if (!before) throw new AppError('NOT_FOUND', 'No price with that id.');
    const amountChanged = input.amountMinor !== undefined && input.amountMinor !== before.amountMinor;
    if (amountChanged && before.razorpayPlanId && input.razorpayPlanId === before.razorpayPlanId) throw new AppError('CONFLICT', 'Create a new plan in Razorpay for the new amount and enter its id.');
    const data = { ...input, ...(amountChanged && input.razorpayPlanId === undefined ? { razorpayPlanId: null } : {}) };
    const price = await tx.planPrice.update({ where: { id }, data });
    await audit(tx, { actorId, action: 'price.update', target: id, reason, meta: changes(before, data) });
    return { price };
  });
}

export async function savePack(actorId: string, id: string, { reason, ...input }: z.infer<typeof packSchema>) {
  if (!/^[a-z0-9_-]{2,64}$/.test(id)) throw new AppError('INVALID_INPUT', 'Use small letters, numbers, dashes and underscores for the id.');
  return db.$transaction(async (tx) => {
    const before = await tx.topupPack.findUnique({ where: { id } });
    const pack = await tx.topupPack.upsert({ where: { id }, update: input, create: { id, ...input } });
    await audit(tx, { actorId, action: before ? 'pack.update' : 'pack.create', target: id, reason, meta: changes(before ?? {}, input) });
    return { pack };
  });
}
