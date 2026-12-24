import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/shell/page-header';
import { textLink } from '@/components/ui/styles';
import { AllowanceForm } from '@/features/admin/allowance-form';
import { AllowancePanel } from '@/features/billing/allowance-panel';
import { Section } from '@/features/settings/parts';
import { formatDate, formatDateTime, formatMinor } from '@/lib/format';
import { getCustomer } from '@/server/admin';
import { requireUser } from '@/server/auth/session';
import { AppError } from '@/server/lib/errors';

export const metadata: Metadata = { title: 'Customer' };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser(['business_admin']);
  const { id } = await params;
  const customer = await getCustomer(id).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') return notFound(); throw e; });
  return (
    <>
      <PageHeader title={customer.name} description={<><span className="break-all">{customer.email}</span> · joined {formatDate(customer.joinedAt)} · two-factor {customer.twoFactorEnabled ? 'on' : 'off'} · <Link href="/admin/customers" className={textLink}>All customers</Link></>} />
      <Section title="Allowance"><AllowancePanel allowance={customer.allowance} planName={customer.allowance.planId} /></Section>
      <Section title="Change the allowance" description="Added units are valid for a year. Credits from before never expire."><AllowanceForm customerId={customer.id} /></Section>
      <Section title="Payments">
        {customer.payments.length === 0 ? <p className="text-ink-soft">No payments.</p> : (
          <ul>{customer.payments.map((p) => <li key={p.id} className="flex justify-between gap-3 border-b border-rule py-2 text-sm"><span>{formatDate(p.createdAt)} · {p.purpose.toLowerCase()} · {p.status.toLowerCase()}</span><span className="tabular">{formatMinor(p.amountMinor, p.currency)}</span></li>)}</ul>
        )}
      </Section>
      <Section title="Staff actions on this account">
        {customer.adjustments.length === 0 ? <p className="text-ink-soft">None.</p> : (
          <ul>{customer.adjustments.map((a, i) => <li key={i} className="border-b border-rule py-2 text-sm">{formatDateTime(a.createdAt)} · {a.action}{a.reason ? `: ${a.reason}` : ''}</li>)}</ul>
        )}
      </Section>
    </>
  );
}
