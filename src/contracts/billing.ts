import { z } from 'zod';

export interface PlanView { id: 'free' | 'plus' | 'pro'; name: string; quickPerMonth: number; deepPerMonth: number; thesisLimit: number; features: string[]; prices: { id: string; interval: 'MONTH' | 'YEAR'; currency: string; amountMinor: number }[] }
export interface TopupView { id: string; name: string; unit: 'QUICK' | 'DEEP'; quantity: number; currency: string; amountMinor: number; validDays: number }
export interface AllowanceView { quick: { remaining: number; total: number }; deep: { remaining: number; total: number }; resetsAt: string | null; planId: PlanView['id']; status: string; cancelAtPeriodEnd: boolean; theses: { used: number; limit: number } }
export interface UsageRow { id: string; delta: number; unit: 'QUICK' | 'DEEP'; kind: string; description: string; runId: string | null; createdAt: string }
export const checkoutRequestSchema = z.discriminatedUnion('purpose', [
  z.object({ purpose: z.literal('SUBSCRIPTION'), priceId: z.string().max(64), idempotencyKey: z.string().uuid() }),
  z.object({ purpose: z.literal('TOPUP'), packId: z.string().max(64), idempotencyKey: z.string().uuid() }),
]);
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;
/** Handed to Razorpay Checkout. Access is granted only by the webhook, never by the browser callback. */
export interface CheckoutSession { paymentId: string; keyId: string; orderId: string | null; subscriptionId: string | null; amountMinor: number; currency: string; testMode: boolean }
