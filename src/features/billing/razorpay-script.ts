'use client';
import type { CheckoutSession } from '@/contracts';
import { BRAND } from '@/lib/brand';

const SRC = 'https://checkout.razorpay.com/v1/checkout.js';
interface RazorpayOptions {
  key: string; name: string; description: string; amount: number; currency: string;
  order_id?: string; subscription_id?: string;
  handler: () => void; modal: { ondismiss: () => void };
}
declare global { interface Window { Razorpay?: new (options: RazorpayOptions) => { open: () => void } } }

/** Third-party code: fetched only after someone presses a buy button. */
function load(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SRC;
    script.onload = () => resolve();
    script.onerror = () => { script.remove(); reject(new Error('The Razorpay payment window could not be loaded. Nothing was charged. Check your connection or ad blocker and try again.')); };
    document.head.append(script);
  });
}

export async function openRazorpay(session: CheckoutSession, description: string, on: { paid: () => void; closed: () => void }) {
  await load();
  if (!window.Razorpay) throw new Error('The Razorpay payment window did not start. Nothing was charged.');
  new window.Razorpay({
    key: session.keyId, name: BRAND.name, description, amount: session.amountMinor, currency: session.currency,
    ...(session.subscriptionId ? { subscription_id: session.subscriptionId } : { order_id: session.orderId ?? undefined }),
    handler: on.paid, modal: { ondismiss: on.closed },
  }).open();
}
