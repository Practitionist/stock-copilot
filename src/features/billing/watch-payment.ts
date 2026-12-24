'use client';
import { api } from '@/features/settings/client';

const WAITS_MS = [1000, 2000, 2000, 3000, 3000, 5000, 5000, 10_000, 10_000, 15_000, 15_000, 20_000];

/** Asks our server until the webhook has settled the payment, for about a minute and a half. */
export async function watchPayment(paymentId: string): Promise<'CAPTURED' | 'FAILED' | 'HELD' | 'UNKNOWN'> {
  for (const wait of WAITS_MS) {
    await new Promise((r) => setTimeout(r, wait));
    const { payments } = await api<{ payments: { id: string; status: string }[] }>('/api/billing/payments').catch(() => ({ payments: [] }));
    const status = payments.find((p) => p.id === paymentId)?.status;
    if (status === 'CAPTURED' || status === 'FAILED' || status === 'HELD') {
      // Reading the allowance also creates this period's grants, so the refreshed page shows them.
      await api('/api/billing/allowance').catch(() => null);
      return status;
    }
  }
  return 'UNKNOWN';
}
