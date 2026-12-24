import 'server-only';
import type { PlanView, TopupView } from '@/contracts';
import { db } from '@/server/db';
import { policy } from '@/server/policy';
import { planExtras } from './plan-lines';
import { razorpayMode } from './razorpay';

export interface Catalogue { plans: PlanView[]; topups: TopupView[]; canBuy: boolean; cannotBuyReason: string | null; testMode: boolean }

export async function getCatalogue(): Promise<Catalogue> {
  const { canSellPlans, canChargeForDeepMemo } = policy();
  const mode = razorpayMode();
  const [plans, packs] = await Promise.all([
    db.plan.findMany({ where: { active: true }, include: { prices: { where: { active: true }, orderBy: { interval: 'asc' } } }, orderBy: { rank: 'asc' } }),
    db.topupPack.findMany({ where: { active: true, unit: { in: canChargeForDeepMemo ? ['QUICK', 'DEEP'] : ['QUICK'] } }, orderBy: [{ unit: 'asc' }, { quantity: 'asc' }] }),
  ]);
  const cannotBuyReason = !canSellPlans ? 'We are not taking payments yet. Everything on the free plan stays free.' : mode === 'off' || mode === 'refused' ? 'Payments are not switched on yet.' : null;
  return {
    plans: plans.map((p) => ({ id: p.id as PlanView['id'], name: p.name, quickPerMonth: p.quickPerMonth, deepPerMonth: p.deepPerMonth, thesisLimit: p.thesisLimit, features: planExtras(p.features), prices: p.prices.map((x) => ({ id: x.id, interval: x.interval as 'MONTH' | 'YEAR', currency: x.currency, amountMinor: x.amountMinor })) })),
    topups: packs.map((p) => ({ id: p.id, name: p.name, unit: p.unit as TopupView['unit'], quantity: p.quantity, currency: p.currency, amountMinor: p.amountMinor, validDays: p.validDays })),
    canBuy: cannotBuyReason === null, cannotBuyReason, testMode: mode === 'test',
  };
}

export interface PaymentView { id: string; purpose: string; amountMinor: number; currency: string; status: string; createdAt: string }
export async function listPayments(userId: string): Promise<PaymentView[]> {
  // A checkout replaced by a newer one and never paid is of no interest to anyone.
  const rows = await db.payment.findMany({ where: { userId, status: { not: 'SUPERSEDED' } }, orderBy: { createdAt: 'desc' }, take: 100 });
  return rows.map((p) => ({ id: p.id, purpose: p.purpose, amountMinor: p.amountMinor, currency: p.currency, status: p.status, createdAt: p.createdAt.toISOString() }));
}
