import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { env } from '@/server/env';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { policy } from '@/server/policy';

const API = 'https://api.razorpay.com/v1';
const notReady = (message = 'Payments are not switched on yet. Nothing was charged.') => new AppError('NOT_CONFIGURED', message);

/** A live key works only in production, and only once a registration number is on file. */
export function razorpayMode(): 'off' | 'test' | 'live' | 'refused' {
  const { RAZORPAY_KEY_ID: id, RAZORPAY_SECRET: secret, NODE_ENV } = env();
  if (!id || !secret) return 'off';
  if (id.startsWith('rzp_test_')) return 'test';
  return policy().registered && NODE_ENV === 'production' ? 'live' : 'refused';
}
export function razorpayKey() {
  const mode = razorpayMode();
  if (mode === 'off' || mode === 'refused') throw notReady();
  return { keyId: env().RAZORPAY_KEY_ID!, secret: env().RAZORPAY_SECRET!, testMode: mode === 'test' };
}

async function call<T>(path: string, body: object, schema: z.ZodType<T>, accept?: (errorText: string) => T | null): Promise<T> {
  const { keyId, secret } = razorpayKey();
  const response = await fetch(`${API}${path}`, {
    method: 'POST', headers: { authorization: `Basic ${Buffer.from(`${keyId}:${secret}`).toString('base64')}`, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const parsed = response?.ok ? schema.safeParse(await response.json().catch(() => null)) : null;
  if (parsed?.success) return parsed.data;
  if (accept && response?.status === 400) {
    const accepted = accept(await response.text().catch(() => ''));
    if (accepted !== null) return accepted;
  }
  log.error('razorpay.request_failed', { path: path.split('/')[1], status: response?.status ?? 0 });
  throw new AppError('UNAVAILABLE', 'The payment service did not respond as expected. Nothing was charged. Please try again.');
}

export const createOrder = (input: { amountMinor: number; currency: string; paymentId: string }) =>
  call('/orders', { amount: input.amountMinor, currency: input.currency, receipt: input.paymentId, notes: { paymentId: input.paymentId } }, z.object({ id: z.string(), amount: z.number(), currency: z.string() }));
/** Five years of monthly renewals; the customer can stop at any time. */
export const createSubscription = (input: { planId: string; paymentId: string }) =>
  call('/subscriptions', { plan_id: input.planId, total_count: 60, quantity: 1, customer_notify: 1, notes: { paymentId: input.paymentId } }, z.object({ id: z.string() }));
/** The gateway answers 400 when a subscription is already over. That is the result we wanted, so it counts as done. */
const ALREADY_OVER = /\bin (?:cancelled|completed|expired) (?:status|state)\b|\balready (?:cancelled|completed|expired)\b/i;
export const cancelRemoteSubscription = (id: string, atPeriodEnd: boolean) =>
  call(`/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atPeriodEnd ? 1 : 0 }, z.object({ id: z.string() }), (error) => (ALREADY_OVER.test(error) ? { id } : null));

export function verifySignature(rawBody: Buffer, signature: string | null): boolean {
  const secret = env().RAZORPAY_WEBHOOK_SECRET;
  if (!secret) throw notReady('Payment notifications are not set up.');
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  return timingSafeEqual(createHmac('sha256', secret).update(rawBody).digest(), Buffer.from(signature, 'hex'));
}

const entity = <T extends z.ZodRawShape>(shape: T) => z.object({ entity: z.object(shape) }).optional();
/** Only these fields are read and stored. The payer's email, phone and card details in the original are dropped. */
export const webhookSchema = z.object({
  event: z.string().max(80),
  created_at: z.number().int().optional(),
  payload: z.object({
    payment: entity({ id: z.string(), order_id: z.string().nullish(), amount: z.number().int(), currency: z.string(), status: z.string(), amount_refunded: z.number().int().nullish() }),
    subscription: entity({ id: z.string(), status: z.string().nullish(), current_start: z.number().int().nullish(), current_end: z.number().int().nullish(), ended_at: z.number().int().nullish() }),
    refund: entity({ id: z.string(), payment_id: z.string(), amount: z.number().int(), status: z.string().nullish() }),
  }),
});
export type WebhookBody = z.infer<typeof webhookSchema>;
