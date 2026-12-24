import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { RequestUpdateForm } from '@/features/admin/request-form';
import { formatMicroUsd } from '@/features/admin/money';
import { Section } from '@/features/settings/parts';
import { formatDate, formatMinor, formatNumber } from '@/lib/format';
import { getKpis, listOpenPrivacyRequests } from '@/server/admin';
import { requireUser } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Overview' };

function Kpi({ label, value, definition }: { label: string; value: string; definition: string }) {
  return (
    <div className="border-b border-rule py-3">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="tabular text-2xl font-semibold">{value}</dd>
      <dd className="text-[13px] text-ink-faint">{definition}</dd>
    </div>
  );
}

export default async function AdminPage() {
  await requireUser(['business_admin']);
  const [kpis, { requests }] = await Promise.all([getKpis(), listOpenPrivacyRequests()]);
  const since = (days: number) => `Measured from ${formatDate(new Date(Date.parse(kpis.asOf) - days * 86_400_000))} to ${formatDate(kpis.asOf)}.`;
  const n = (v: number) => formatNumber(v, 0);
  const paying = kpis.paying.reduce((s, p) => s + p.count, 0);
  return (
    <>
      <PageHeader title="Overview" description="Counts and sums from our own records. Nothing here is estimated or projected." />
      <Section title="People">
        <dl className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
          <Kpi label="Investor accounts" value={n(kpis.users.total)} definition={`All accounts with the investor role, as of ${formatDate(kpis.asOf)}.`} />
          <Kpi label="New in 7 days" value={n(kpis.users.new7d)} definition={`Investor accounts created. ${since(7)}`} />
          <Kpi label="New in 30 days" value={n(kpis.users.new30d)} definition={`Investor accounts created. ${since(30)}`} />
          <Kpi label="Asked in 7 days" value={n(kpis.users.askedLast7d)} definition={`People who asked for a quick answer or full report. ${since(7)}`} />
          <Kpi label="Asked in 30 days" value={n(kpis.users.askedLast30d)} definition={`People who asked for a quick answer or full report. ${since(30)}`} />
          <Kpi label="People with a live thesis" value={n(kpis.theses.people)} definition={`${n(kpis.theses.active)} theses that are not drafts or archived, as of ${formatDate(kpis.asOf)}.`} />
        </dl>
      </Section>
      <Section title="Money and cost">
        <dl className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
          <Kpi label="Paying now" value={n(paying)} definition={`People inside a paid period on ${formatDate(kpis.asOf)}.${kpis.paying.map((p) => ` ${p.planId} ${p.interval.toLowerCase()}ly: ${p.count}.`).join('')}`} />
          {kpis.received30d.length === 0 ? <Kpi label="Received in 30 days" value="Nothing" definition={`No captured payments. ${since(30)}`} /> : kpis.received30d.map((r) => (
            <Kpi key={r.currency} label={`Received in 30 days (${r.currency})`} value={formatMinor(r.amountMinor, r.currency)} definition={`${n(r.payments)} captured payments, GST included, refunds left out. ${since(30)}`} />
          ))}
          <Kpi label="AI cost in 30 days" value={formatMicroUsd(kpis.runs30d.costMicroUsd)} definition={`Recorded model cost of ${n(kpis.runs30d.total)} runs. ${since(30)}`} />
        </dl>
      </Section>
      <Section title="Privacy requests" description={`${n(kpis.openPrivacyRequests.total)} open, ${n(kpis.openPrivacyRequests.overdue)} past the answer date. Soonest due first.`}>
        {requests.length === 0 ? <p className="text-ink-soft">Nothing is waiting for an answer.</p> : (
          <ul>
            {requests.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 border-b border-rule py-3">
                <p><strong>{r.type === 'CORRECTION' ? 'Correction' : 'Grievance'}</strong> from {r.email ?? 'a deleted account'} · due {formatDate(r.dueAt)} {r.overdue ? <Badge tone="down">Overdue</Badge> : null}</p>
                <p className="max-w-prose text-sm break-words whitespace-pre-wrap">{r.details}</p>
                <RequestUpdateForm id={r.id} />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
