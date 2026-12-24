'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Button, type ButtonVariant } from '@/components/ui/button';
import type { CheckoutRequest, CheckoutSession } from '@/contracts';
import { ApiFailure, api } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { openRazorpay } from './razorpay-script';
import { watchPayment } from './watch-payment';

export type Item = { purpose: 'SUBSCRIPTION'; priceId: string } | { purpose: 'TOPUP'; packId: string };
type Stage = { name: 'idle' | 'opening' | 'confirming' | 'confirmed' | 'unconfirmed' } | { name: 'failed'; message: string };

/**
 * Starts a purchase. Nothing here grants anything: the Razorpay callback only tells us to start
 * asking our server, and the server only says yes once Razorpay's signed webhook has arrived.
 */
export function CheckoutButton({ item, label, description, testMode, variant = 'secondary' }: { item: Item; label: string; description: string; testMode: boolean; variant?: ButtonVariant }) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>({ name: 'idle' });
  // The same key on a retry finds the first attempt instead of making a second one.
  const key = useRef<string | null>(null);

  const confirm = async (paymentId: string) => {
    setStage({ name: 'confirming' });
    const result = await watchPayment(paymentId);
    if (result === 'CAPTURED') { key.current = null; setStage({ name: 'confirmed' }); }
    else if (result === 'FAILED') { key.current = null; setStage({ name: 'failed', message: 'Razorpay reported that this payment failed. Your allowance has not changed.' }); }
    else if (result === 'HELD') { key.current = null; setStage({ name: 'failed', message: 'We received your payment but could not apply it, because your plan had changed. Your current plan is not affected. Our team will refund it or contact you. Please do not pay again.' }); }
    else setStage({ name: 'unconfirmed' });
    router.refresh();
  };

  const start = async () => {
    setStage({ name: 'opening' });
    try {
      key.current ??= crypto.randomUUID();
      const body: CheckoutRequest = { ...item, idempotencyKey: key.current };
      const session = await api<CheckoutSession>('/api/billing/checkout', 'POST', body);
      await openRazorpay(session, description, { paid: () => void confirm(session.paymentId), closed: () => setStage((s) => (s.name === 'opening' ? { name: 'idle' } : s)) });
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'CONFLICT') key.current = null;
      setStage({ name: 'failed', message: error instanceof Error ? error.message : 'Payment could not be started. Nothing was charged.' });
    }
  };

  const busy = stage.name === 'opening' || stage.name === 'confirming';
  return (
    <div className="flex flex-col items-start gap-1">
      <Button variant={variant} pending={busy} onClick={() => void start()} disabled={stage.name === 'confirmed' || stage.name === 'unconfirmed'}>{label}</Button>
      {testMode && stage.name === 'opening' ? <p className="text-sm text-ink-soft">Test mode: no money moves.</p> : null}
      <p role="status" className="max-w-prose text-sm text-ink-soft empty:hidden">
        {stage.name === 'confirming' ? 'Confirming with Razorpay. This can take a minute. Please do not pay again.'
          : stage.name === 'confirmed' ? 'Razorpay has confirmed the payment. Your allowance above is up to date.'
          : stage.name === 'unconfirmed' ? 'We have not had confirmation from Razorpay yet. If money left your account it will show under Payments once they tell us. Please do not pay again. If it has not appeared in a few hours, write to us from the privacy page.'
          : ''}
      </p>
      <ErrorText>{stage.name === 'failed' ? stage.message : null}</ErrorText>
    </div>
  );
}
