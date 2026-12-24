import 'server-only';
import { cache } from 'react';
import type { BillingService } from '@/contracts';
import { createCheckout } from './checkout';
import { assertThesisSlot, debitForRun, getAllowance, refundRun } from './ledger';

/** The frame and the page inside it both show the allowance. While one page renders it is read once; elsewhere this changes nothing. */
const allowanceOnce = cache(getAllowance);

export const billingService: BillingService = { getAllowance: allowanceOnce, debitForRun, refundRun, assertThesisSlot, createCheckout };
export { getCatalogue, listPayments, type Catalogue, type PaymentView } from './catalogue';
export { cancelEverythingNow, cancelSubscription } from './checkout';
export { listUsage } from './ledger';
export { reconcileLedger, runBillingMaintenance, type LedgerMismatch } from './maintenance';
export { processEvent, receiveWebhook } from './webhook';
