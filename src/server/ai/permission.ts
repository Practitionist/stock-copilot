import 'server-only';
import { hasConsent } from '@/server/privacy/consent';
import { checkBudget } from './budget';
import { aiStatus } from './config';

export const NO_CONSENT = 'You have not agreed to AI processing. You can turn it on in Settings, under Privacy.';
export type AiPermission = { ok: true } | { ok: false; reason: 'not_configured' | 'no_consent' | 'budget'; code: string; text: string };

/**
 * The one answer to "may anything about this person be sent to an AI provider now?". It covers the
 * kill switch, the key, consent and the budget. Embedding a search query counts as sending.
 */
export async function aiPermission(input: { userId: string | null; reserveMicroUsd: number; runId?: string; /** Tests skip the key check. */ configured?: boolean }): Promise<AiPermission> {
  const status = aiStatus();
  if (!(input.configured ?? status.configured)) return { ok: false, reason: 'not_configured', code: status.code ?? 'NO_KEY', text: status.reason ?? 'AI answers are not available.' };
  if (input.userId && !(await hasConsent(input.userId, 'AI_PROCESSING'))) return { ok: false, reason: 'no_consent', code: 'no_consent', text: NO_CONSENT };
  const budget = await checkBudget(input.userId, input.runId, input.reserveMicroUsd);
  return budget.ok ? { ok: true } : { ok: false, reason: 'budget', code: budget.code, text: budget.text };
}
