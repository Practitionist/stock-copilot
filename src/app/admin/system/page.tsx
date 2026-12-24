import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { AlertList, HealthList } from '@/features/admin/health-list';
import { RetryWebhook } from '@/features/admin/request-form';
import { Section } from '@/features/settings/parts';
import { formatDateTime } from '@/lib/format';
import { getSystemHealth } from '@/server/admin';
import { requireUser } from '@/server/auth/session';
import { getAlerts } from '@/server/observability';

export const metadata: Metadata = { title: 'System' };

export default async function SystemPage() {
  await requireUser(['staff_engineer']);
  const [health, { alerts }] = await Promise.all([getSystemHealth(), getAlerts()]);
  return (
    <>
      <PageHeader title="System" description={`Checked ${formatDateTime(health.checkedAt)}. “Not configured” means the service has not been set up, not that it failed.`} />
      <Section title="Alerts">
        {alerts.length === 0 ? <p className="text-ink-soft">Nothing needs attention right now. Answer-quality rates are only judged from 20 answers in a day.</p> : <AlertList alerts={alerts} />}
      </Section>
      <Section title="Services"><HealthList items={health.services} /></Section>
      <Section title="Data freshness"><HealthList items={health.data} /></Section>
      <Section title="Payment notifications waiting" description={`${health.webhooks.waiting} not processed yet.`}>
        {health.webhooks.oldest.length === 0 ? <p className="text-ink-soft">Nothing is waiting.</p> : (
          <ul>
            {health.webhooks.oldest.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-rule py-2">
                <span className="min-w-0 text-sm break-all"><strong>{w.type}</strong> · {formatDateTime(w.createdAt)}<span className="block text-ink-soft">{w.id}{w.error ? ` · ${w.error}` : ''}</span></span>
                <RetryWebhook id={w.id} />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
