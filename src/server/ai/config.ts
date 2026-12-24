import 'server-only';
import { env } from '@/server/env';
import type { RunLimits } from './runtime/port';

/** Starting values from the plan. Change them only with an eval run to show why. */
export const LIMITS = {
  quick: { maxSteps: 8, maxOutputTokens: 4000, timeoutMs: 30_000, maxTotalTokens: 120_000, maxCostMicroUsd: 40_000 },
  planner: { maxSteps: 1, maxOutputTokens: 1500, timeoutMs: 30_000, maxTotalTokens: 30_000, maxCostMicroUsd: 60_000 },
  worker: { maxSteps: 6, maxOutputTokens: 3000, timeoutMs: 110_000, maxTotalTokens: 90_000, maxCostMicroUsd: 120_000 },
  // Lays out the board, may correct it once, then writes.
  writer: { maxSteps: 4, maxOutputTokens: 7000, timeoutMs: 80_000, maxTotalTokens: 90_000, maxCostMicroUsd: 200_000 },
  repair: { maxSteps: 1, maxOutputTokens: 6000, timeoutMs: 40_000, maxTotalTokens: 90_000, maxCostMicroUsd: 150_000 },
  adviceCheck: { maxSteps: 1, maxOutputTokens: 300, timeoutMs: 15_000, maxTotalTokens: 20_000, maxCostMicroUsd: 20_000 },
  task: { maxSteps: 1, maxOutputTokens: 3000, timeoutMs: 45_000, maxTotalTokens: 60_000, maxCostMicroUsd: 60_000 },
} as const satisfies Record<string, RunLimits>;

/** Whole-run ceilings, across every model call the run makes. */
export const RUN_CEILING = {
  quick: { timeoutMs: 60_000, costMicroUsd: 80_000 },
  deep: { timeoutMs: 280_000, costMicroUsd: 600_000 },
  task: { timeoutMs: 60_000, costMicroUsd: 80_000 },
} as const;

/**
 * What one run is expected to cost, held back from the budget while it is going. Holding back the
 * ceiling instead would let a handful of open runs block everyone; the ceiling still stops each run.
 */
export const RESERVE_MICRO_USD = { quick: 10_000, deep: 250_000, task: 10_000 } as const;
/** People without a plan or top-up share this part of the daily budget, so they can never use up what paying users rely on. */
export const FREE_POOL_SHARE = 0.4;
/** Stopping an answer is free this many times a day. After that it uses the allowance, because the model has already been paid. */
export const FREE_STOPS_PER_DAY = 3;
/** Full reports by people without a plan, per network address and day. New accounts are free to make, addresses less so. */
export const FREE_DEEP_PER_ADDRESS = 3;
/** Plans a day. A plan costs about a tenth of a memo, so this only stops misuse: per person, and per address for people without a plan. */
export const PLANS_PER_PERSON = 20, PLANS_PER_ADDRESS = 60;

/** A RUNNING row older than this lost its server. It is failed and refunded. */
export const STALE_AFTER_MS = 6 * 60_000;
export const MAX_WORKERS = 5;

/**
 * USD per million tokens, read from the AI Gateway catalogue on 2026-12-24. Unknown models use the
 * most expensive row, so a config change can make budgets too strict but never too loose.
 */
const PRICES: Record<string, { input: number; output: number; longInput?: { above: number; input: number; output: number } }> = {
  'anthropic/claude-haiku-5.5': { input: 0.1, output: 0.5, longInput: { above: 100_000, input: 0.5, output: 2.5 } },
  'anthropic/claude-sonnet-5.6': { input: 2, output: 10 },
  'google/gemini-3.8-flash': { input: 0.75, output: 3.75 },
};
const UNKNOWN: (typeof PRICES)[string] = { input: 15, output: 75 };
/** Cached input is billed as full input here: an over-estimate, on purpose. */
export function costMicroUsd(modelId: string, inputTokens: number, outputTokens: number): number {
  const p = PRICES[modelId] ?? UNKNOWN;
  const rate = p.longInput && inputTokens > p.longInput.above ? p.longInput : p;
  return Math.ceil(inputTokens * rate.input + outputTokens * rate.output);
}

export type AiOffReason = 'DISABLED' | 'NO_KEY';
export function aiStatus(): { configured: boolean; reason: string | null; code: AiOffReason | null } {
  const e = env();
  if (!e.AI_ENABLED) return { configured: false, code: 'DISABLED', reason: 'AI answers are switched off at the moment.' };
  if (!e.AI_GATEWAY_API_KEY && !e.VERCEL_OIDC_TOKEN) return { configured: false, code: 'NO_KEY', reason: 'AI answers are not set up on this site yet.' };
  return { configured: true, code: null, reason: null };
}
