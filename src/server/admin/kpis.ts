import 'server-only';
import { db } from '@/server/db';

export interface Kpis {
  asOf: string;
  users: { total: number; new7d: number; new30d: number; askedLast7d: number; askedLast30d: number };
  paying: { planId: string; interval: string; count: number }[];
  /** Captured minus fully refunded, by currency. Includes GST. */
  received30d: { currency: string; amountMinor: number; payments: number }[];
  runs30d: { total: number; byStatus: Record<string, number>; costMicroUsd: number };
  theses: { active: number; people: number };
  openPrivacyRequests: { total: number; overdue: number };
}

/** Every figure is a count or a sum over our own tables. Nothing is estimated or projected. */
export async function getKpis(now = new Date()): Promise<Kpis> {
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const [users, asked, paying, received, runs, theses, requests] = await Promise.all([
    db.$queryRaw<{ total: number; new7d: number; new30d: number }[]>`SELECT count(*)::int AS total, count(*) FILTER (WHERE created_at >= ${ago(7)})::int AS new7d, count(*) FILTER (WHERE created_at >= ${ago(30)})::int AS new30d FROM better_auth_users WHERE role = 'investor'`,
    db.$queryRaw<{ d7: number; d30: number }[]>`SELECT count(DISTINCT user_id) FILTER (WHERE created_at >= ${ago(7)})::int AS d7, count(DISTINCT user_id)::int AS d30 FROM ai_runs WHERE created_at >= ${ago(30)} AND kind IN ('QUICK_ANSWER', 'DEEP_MEMO')`,
    db.$queryRaw<Kpis['paying']>`SELECT s.plan_id AS "planId", p.interval, count(DISTINCT s.user_id)::int AS count FROM subscriptions s JOIN plan_prices p ON p.id = s.price_id WHERE s.status IN ('ACTIVE', 'PAST_DUE', 'CANCELLED') AND s.current_period_start <= ${now} AND s.current_period_end > ${now} GROUP BY 1, 2 ORDER BY 1, 2`,
    db.$queryRaw<{ currency: string; amountMinor: bigint; payments: number }[]>`SELECT currency, sum(amount_minor)::bigint AS "amountMinor", count(*)::int AS payments FROM payments WHERE status = 'CAPTURED' AND created_at >= ${ago(30)} GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<{ status: string; count: number; cost: bigint }[]>`SELECT status::text, count(*)::int AS count, sum(cost_micro_usd)::bigint AS cost FROM ai_runs WHERE created_at >= ${ago(30)} GROUP BY 1`,
    db.$queryRaw<{ active: number; people: number }[]>`SELECT count(*)::int AS active, count(DISTINCT user_id)::int AS people FROM theses WHERE status::text NOT IN ('DRAFT', 'ARCHIVED')`,
    db.$queryRaw<{ total: number; overdue: number }[]>`SELECT count(*)::int AS total, count(*) FILTER (WHERE due_at < ${now})::int AS overdue FROM privacy_requests WHERE status IN ('RECEIVED', 'IN_PROGRESS')`,
  ]);
  return {
    asOf: now.toISOString(),
    users: { ...users[0], askedLast7d: asked[0].d7, askedLast30d: asked[0].d30 }, paying,
    received30d: received.map((r) => ({ ...r, amountMinor: Number(r.amountMinor) })),
    runs30d: { total: runs.reduce((n, r) => n + r.count, 0), byStatus: Object.fromEntries(runs.map((r) => [r.status, r.count])), costMicroUsd: Number(runs.reduce((n, r) => n + r.cost, BigInt(0))) },
    theses: theses[0], openPrivacyRequests: requests[0],
  };
}
