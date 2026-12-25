import 'server-only';
import { reconcileLedger } from '@/server/billing';
import { razorpayMode } from '@/server/billing/razorpay';
import { db } from '@/server/db';
import { emailEnabled } from '@/server/email';
import { env } from '@/server/env';
import { uploadMode } from '@/server/filings/upload-mode';
import { policy } from '@/server/policy';

export type HealthStatus = 'ok' | 'attention' | 'not_configured';
export interface HealthItem { id: string; label: string; status: HealthStatus; detail: string; at?: string | null }
export interface SystemHealth { checkedAt: string; services: HealthItem[]; jobs: HealthItem[]; data: HealthItem[]; webhooks: { waiting: number; oldest: { id: string; type: string; error: string | null; createdAt: string }[] } }

const configured = (id: string, label: string, on: boolean, detail = 'Set up'): HealthItem => ({ id, label, status: on ? 'ok' : 'not_configured', detail: on ? detail : 'Not configured' });

export async function getSystemHealth(now = new Date()): Promise<SystemHealth> {
  const started = performance.now();
  await db.$queryRaw`SELECT 1`;
  const dbMs = Math.round(performance.now() - started);
  const [mismatches, jobs, data, waiting, oldest] = await Promise.all([reconcileLedger(), jobItems(now), dataItems(now), db.webhookEvent.count({ where: { processedAt: null } }), db.webhookEvent.findMany({ where: { processedAt: null }, orderBy: { createdAt: 'asc' }, take: 20, select: { id: true, type: true, error: true, createdAt: true } })]);
  const e = env();
  const razorpay = razorpayMode();
  const ai = !e.AI_ENABLED ? ('off' as const) : e.AI_GATEWAY_API_KEY || e.VERCEL_OIDC_TOKEN ? ('on' as const) : ('missing' as const);
  return {
    checkedAt: now.toISOString(),
    services: [
      { id: 'database', label: 'Database', status: dbMs > 1000 ? 'attention' : 'ok', detail: `Answered in ${dbMs} ms` },
      { id: 'ledger', label: 'Usage ledger', status: mismatches.length ? 'attention' : 'ok', detail: mismatches.length ? `${mismatches.length} balances do not match their entries` : 'All balances match their entries' },
      { id: 'ai', label: 'AI models', status: ai === 'on' ? 'ok' : ai === 'off' ? 'attention' : 'not_configured', detail: ai === 'on' ? `Quick: ${e.AI_MODEL_QUICK}. Deep: ${e.AI_MODEL_DEEP}. Key present; not tested here.` : ai === 'off' ? 'Switched off by AI_ENABLED' : 'Not configured' },
      { id: 'payments', label: 'Payments', status: razorpay === 'off' ? 'not_configured' : razorpay === 'refused' || !e.RAZORPAY_WEBHOOK_SECRET ? 'attention' : 'ok', detail: razorpay === 'off' ? 'Not configured' : razorpay === 'refused' ? 'A live key is set but is refused until registration is on file' : !e.RAZORPAY_WEBHOOK_SECRET ? 'Webhook secret is missing, so no purchase can be completed' : razorpay === 'test' ? 'Test mode' : 'Live mode' },
      { id: 'registration', label: 'SEBI registration', status: policy().registered ? 'ok' : 'not_configured', detail: policy().registered ? 'On file' : 'Not configured. Selling is blocked in production.' },
      configured('email', 'Email', emailEnabled()), configured('files', 'File storage', uploadMode().mode === 'storage', 'Settings present; not tested here.'),
      configured('india-data', 'India data vendor', Boolean(e.INDIA_VENDOR_BASE_URL && e.INDIA_VENDOR_API_KEY && e.INDIA_VENDOR_LICENCE_REF)),
      configured('sentry', 'Error tracking (Sentry)', Boolean(e.SENTRY_DSN)), configured('langfuse', 'AI tracing (Langfuse)', Boolean(e.LANGFUSE_PUBLIC_KEY && e.LANGFUSE_SECRET_KEY)),
    ],
    jobs, data, webhooks: { waiting, oldest: oldest.map((w) => ({ ...w, createdAt: w.createdAt.toISOString() })) },
  };
}

/** The latest run of each job. A job that has never run does not appear, because we would only be guessing its name. */
async function jobItems(now: Date): Promise<HealthItem[]> {
  const rows = await db.jobRun.findMany({ distinct: ['name'], orderBy: [{ name: 'asc' }, { startedAt: 'desc' }] });
  return rows.map((r) => {
    const stuck = r.status === 'RUNNING' && now.getTime() - r.startedAt.getTime() > 3_600_000;
    return { id: r.name, label: r.name, status: r.status === 'FAILED' || stuck ? 'attention' : 'ok', detail: stuck ? 'Started over an hour ago and has not finished' : r.status === 'FAILED' ? `Failed${r.error ? `: ${r.error.slice(0, 200)}` : ''}` : r.status === 'RUNNING' ? 'Running' : 'Succeeded', at: (r.finishedAt ?? r.startedAt).toISOString() };
  });
}

async function dataItems(now: Date): Promise<HealthItem[]> {
  const [bars, statements, filings, fx] = await Promise.all([
    db.$queryRaw<{ country: string; at: Date }[]>`SELECT i.country, max(b.date) AS at FROM price_bars b JOIN instruments i ON i.id = b.instrument_id GROUP BY 1`,
    db.$queryRaw<{ country: string; at: Date }[]>`SELECT i.country, max(s.created_at) AS at FROM statement_periods s JOIN instruments i ON i.id = s.instrument_id GROUP BY 1`,
    db.$queryRaw<{ country: string; at: Date }[]>`SELECT i.country, max(f.created_at) AS at FROM filings f JOIN instruments i ON i.id = f.instrument_id WHERE f.owner_user_id IS NULL GROUP BY 1`,
    db.$queryRaw<{ at: Date | null }[]>`SELECT max(date) AS at FROM fx_rates`,
  ]);
  /** Five days covers a long weekend for daily data. Filings arrive in bursts, so they are given a quarter. */
  const item = (id: string, label: string, at: Date | null | undefined, maxDays: number): HealthItem => {
    if (!at) return { id, label, status: 'not_configured', detail: 'No data loaded', at: null };
    const days = Math.floor((now.getTime() - new Date(at).getTime()) / 86_400_000);
    return { id, label, status: days > maxDays ? 'attention' : 'ok', detail: days < 1 ? 'Updated within a day' : `Last updated ${days} ${days === 1 ? 'day' : 'days'} ago`, at: new Date(at).toISOString() };
  };
  return [...(['IN', 'US'] as const).flatMap((c) => {
    const name = c === 'IN' ? 'India' : 'US';
    const of = (rows: { country: string; at: Date }[]) => rows.find((r) => r.country === c)?.at;
    return [item(`prices-${c}`, `${name} prices`, of(bars), 5), item(`statements-${c}`, `${name} financial statements`, of(statements), 100), item(`filings-${c}`, `${name} filings`, of(filings), 100)];
  }), item('fx', 'Exchange rates', fx[0]?.at, 5)];
}
