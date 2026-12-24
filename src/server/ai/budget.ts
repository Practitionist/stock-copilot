import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { FREE_POOL_SHARE, RESERVE_MICRO_USD, STALE_AFTER_MS } from './config';

const MICRO = 1_000_000;
/** Budgets reset at midnight UTC (05:30 in India). */
export const startOfDay = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

/** People with a running plan (including its last paid days) or an unused top-up. */
const PAYING = Prisma.sql`(
  SELECT user_id FROM subscriptions WHERE status IN ('ACTIVE', 'PAST_DUE', 'CANCELLED') AND current_period_start <= now() AND current_period_end > now()
  UNION SELECT user_id FROM credit_grants WHERE source = 'TOPUP' AND remaining > 0 AND (expires_at IS NULL OR expires_at > now()))`;
export async function isPaying(userId: string): Promise<boolean> {
  const [row] = await db.$queryRaw<{ paying: boolean }[]>`SELECT ${userId} IN ${PAYING} AS paying`;
  return row.paying;
}

export interface BudgetState { globalMicroUsd: number; userMicroUsd: number; freeMicroUsd: number }
/** What today's runs cost, plus the expected cost of every run still going, so parallel requests cannot slip past together. */
export async function spentToday(userId: string | null, excludeRunId?: string): Promise<BudgetState> {
  const now = new Date();
  const [row] = await db.$queryRaw<{ total: number; mine: number; free: number }[]>`
    WITH runs AS (
      SELECT user_id, CASE WHEN status IN ('QUEUED', 'RUNNING', 'VALIDATING') AND created_at >= ${new Date(now.getTime() - STALE_AFTER_MS)}
        THEN GREATEST(cost_micro_usd, CASE kind WHEN 'DEEP_MEMO' THEN ${RESERVE_MICRO_USD.deep}::int WHEN 'QUICK_ANSWER' THEN ${RESERVE_MICRO_USD.quick}::int ELSE ${RESERVE_MICRO_USD.task}::int END)
        ELSE cost_micro_usd END AS amount
      FROM ai_runs WHERE created_at >= ${startOfDay(now)} AND id IS DISTINCT FROM ${excludeRunId ?? null})
    SELECT coalesce(sum(amount), 0)::float8 AS total, coalesce(sum(amount) FILTER (WHERE user_id = ${userId}), 0)::float8 AS mine,
      coalesce(sum(amount) FILTER (WHERE user_id IS NOT NULL AND user_id NOT IN ${PAYING}), 0)::float8 AS free FROM runs`;
  return { globalMicroUsd: row.total, userMicroUsd: row.mine, freeMicroUsd: row.free };
}

export type BudgetVerdict = { ok: true } | { ok: false; code: 'global_budget' | 'free_budget' | 'user_budget'; text: string };
/** `reserveMicroUsd` is what the new work is expected to cost. */
export async function checkBudget(userId: string | null, runId: string | undefined, reserveMicroUsd: number): Promise<BudgetVerdict> {
  const [spent, paying] = await Promise.all([spentToday(userId, runId), userId ? isPaying(userId) : true]);
  const daily = env().AI_DAILY_BUDGET_USD * MICRO;
  const tail = 'so here are the figures and passages we found. Try again tomorrow. It did not use your allowance.';
  if (spent.globalMicroUsd + reserveMicroUsd > daily) return { ok: false, code: 'global_budget', text: `AI answers have reached today’s limit for the whole site, ${tail}` };
  if (!paying && spent.freeMicroUsd + reserveMicroUsd > daily * FREE_POOL_SHARE) return { ok: false, code: 'free_budget', text: `Free AI answers have reached today’s limit, ${tail}` };
  if (userId && spent.userMicroUsd + reserveMicroUsd > env().AI_USER_DAILY_BUDGET_USD * MICRO) return { ok: false, code: 'user_budget', text: `You have reached today’s fair-use limit for AI answers, ${tail}` };
  return { ok: true };
}
