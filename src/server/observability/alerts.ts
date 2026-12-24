import 'server-only';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { spentToday } from '@/server/ai/budget';

/** What staff should look at now. Thresholds live here so the health page and any pager agree. */
export interface AlertStats {
  answers24h: number; firstPass24h: number; factsOnlyAfterAi24h: number; failed24h: number;
  avgCostMicroUsd24h: number | null; avgCostMicroUsdPrior7d: number | null;
  spentTodayMicroUsd: number; budgetMicroUsd: number;
  failedJobs24h: { name: string; count: number }[]; failedWebhooks24h: number;
  /** Hours since any metric was computed. Null when none ever was. */
  metricsAgeHours: number | null; injectionsRemoved24h: number;
}
export type AlertId = 'validator_pass_rate' | 'facts_only_rate' | 'failure_rate' | 'cost_spike' | 'budget' | 'job_failed' | 'webhook_failed' | 'data_stale' | 'injection_seen';
export interface Alert { id: AlertId; severity: 'WATCH' | 'ACTION'; title: string; detail: string }
const MIN_ANSWERS = 20;
const pct = (part: number, whole: number) => Math.round((part / whole) * 100);

export function evaluateAlerts(s: AlertStats): Alert[] {
  const alerts: Alert[] = [];
  const add = (id: AlertId, severity: Alert['severity'], title: string, detail: string) => alerts.push({ id, severity, title, detail });
  // Below 20 answers a single miss would swing the rate, so rates are not judged.
  if (s.answers24h >= MIN_ANSWERS) {
    const pass = pct(s.firstPass24h, s.answers24h);
    if (pass < 80) add('validator_pass_rate', pass < 60 ? 'ACTION' : 'WATCH', 'More AI drafts are failing the source check', `${pass}% passed first time in the last 24 hours. Expected at least 80%.`);
    const facts = pct(s.factsOnlyAfterAi24h, s.answers24h);
    if (facts > 10) add('facts_only_rate', facts > 25 ? 'ACTION' : 'WATCH', 'More questions end without an AI answer', `${facts}% of AI attempts fell back to plain facts. Expected at most 10%.`);
    const failed = pct(s.failed24h, s.answers24h + s.failed24h);
    if (failed > 5) add('failure_rate', failed > 15 ? 'ACTION' : 'WATCH', 'Copilot runs are failing', `${failed}% of runs failed in the last 24 hours. Expected at most 5%.`);
    if (s.avgCostMicroUsd24h !== null && s.avgCostMicroUsdPrior7d && s.avgCostMicroUsd24h > 2 * s.avgCostMicroUsdPrior7d) add('cost_spike', 'WATCH', 'Cost per answer has jumped', `${(s.avgCostMicroUsd24h / s.avgCostMicroUsdPrior7d).toFixed(1)} times the average of the week before.`);
  }
  const used = pct(s.spentTodayMicroUsd, s.budgetMicroUsd);
  if (used >= 80) add('budget', used >= 100 ? 'ACTION' : 'WATCH', used >= 100 ? 'Today’s AI budget is used up' : 'Today’s AI budget is nearly used up', `${used}% used. At 100% the copilot shows plain facts only.`);
  for (const j of s.failedJobs24h) add('job_failed', j.count >= 3 ? 'ACTION' : 'WATCH', `Job failed: ${j.name}`, `${j.count} failed ${j.count === 1 ? 'run' : 'runs'} in the last 24 hours.`);
  if (s.failedWebhooks24h > 0) add('webhook_failed', 'ACTION', 'Payment messages failed to process', `${s.failedWebhooks24h} in the last 24 hours. Someone may have paid without getting access.`);
  if (s.metricsAgeHours !== null && s.metricsAgeHours > 72) add('data_stale', 'WATCH', 'Company figures have not been refreshed', `Last calculated ${Math.floor(s.metricsAgeHours / 24)} days ago.`);
  if (s.injectionsRemoved24h > 0) add('injection_seen', 'WATCH', 'Instructions aimed at the AI were found in documents', `${s.injectionsRemoved24h} sentences were removed before the AI read them. Check which filings they came from.`);
  return alerts;
}

export async function collectAlertStats(now = new Date()): Promise<AlertStats> {
  const day = new Date(now.getTime() - 86_400_000);
  const week = new Date(now.getTime() - 8 * 86_400_000);
  const kinds = { in: ['QUICK_ANSWER' as const, 'DEEP_MEMO' as const] };
  const [ai, failed24h, recent, prior, spent, jobs, failedWebhooks24h, metric] = await Promise.all([
    // Only runs where a model was actually used, so a site without a key does not raise quality alerts.
    db.$queryRaw<{ total: bigint; first_pass: bigint; facts_only: bigint; injections: bigint }[]>`
      SELECT count(*) AS total, count(*) FILTER (WHERE (validation->>'firstPass')::boolean) AS first_pass, count(*) FILTER (WHERE validation->>'outcome' = 'FACTS_ONLY') AS facts_only,
        coalesce(sum((evidence->>'injectionsRemoved')::int), 0) AS injections
      FROM ai_runs WHERE created_at >= ${day} AND kind IN ('QUICK_ANSWER', 'DEEP_MEMO') AND model_id IS NOT NULL AND validation->>'outcome' IS NOT NULL`,
    db.aiRun.count({ where: { createdAt: { gte: day }, kind: kinds, status: 'FAILED', OR: [{ error: null }, { error: { not: 'ALLOWANCE_EXHAUSTED' } }] } }),
    db.aiRun.aggregate({ where: { createdAt: { gte: day }, kind: 'QUICK_ANSWER', costMicroUsd: { gt: 0 } }, _avg: { costMicroUsd: true } }),
    db.aiRun.aggregate({ where: { createdAt: { gte: week, lt: day }, kind: 'QUICK_ANSWER', costMicroUsd: { gt: 0 } }, _avg: { costMicroUsd: true } }),
    spentToday(null),
    db.jobRun.groupBy({ by: ['name'], where: { startedAt: { gte: day }, status: 'FAILED' }, _count: true }),
    db.webhookEvent.count({ where: { createdAt: { gte: day }, error: { not: null } } }),
    db.metricValue.aggregate({ _max: { computedAt: true } }),
  ]);
  const last = metric._max.computedAt;
  return {
    answers24h: Number(ai[0].total), firstPass24h: Number(ai[0].first_pass), factsOnlyAfterAi24h: Number(ai[0].facts_only), injectionsRemoved24h: Number(ai[0].injections), failed24h,
    avgCostMicroUsd24h: recent._avg.costMicroUsd, avgCostMicroUsdPrior7d: prior._avg.costMicroUsd, spentTodayMicroUsd: spent.globalMicroUsd, budgetMicroUsd: env().AI_DAILY_BUDGET_USD * 1_000_000,
    failedJobs24h: jobs.map((j) => ({ name: j.name, count: j._count })), failedWebhooks24h, metricsAgeHours: last ? (now.getTime() - last.getTime()) / 3_600_000 : null,
  };
}
/** For the staff health page. */
export async function getAlerts(): Promise<{ alerts: Alert[]; stats: AlertStats }> {
  const stats = await collectAlertStats();
  return { alerts: evaluateAlerts(stats), stats };
}
