import { notFound } from 'next/navigation';
import { AdminShell } from '@/components/shell/admin-shell';
import { AppShell } from '@/components/shell/app-shell';
import { PageHeader } from '@/components/shell/page-header';
import { EmptyState } from '@/components/data/notes';
import { Button } from '@/components/ui/button';
import type { AllowanceView, SessionUser } from '@/contracts';

const user: SessionUser = { id: 'demo', name: 'Demo person', email: 'demo@example.test', role: 'investor', onboardingCompleted: true, twoFactorEnabled: false };
const allowance: AllowanceView = { quick: { remaining: 12, total: 15 }, deep: { remaining: 1, total: 1 }, resetsAt: '2027-01-01', planId: 'free', status: 'ACTIVE', cancelAtPeriodEnd: false, theses: { used: 1, limit: 2 } };

/** Development preview of the signed-in frames. `?admin` shows the admin one. */
export default async function ShellPreview({ searchParams }: { searchParams: Promise<{ admin?: string }> }) {
  if (process.env.NODE_ENV === 'production') notFound();
  const body = (
    <>
      <PageHeader title="Theses" description="Why you own each company, checked against new filings." actions={<Button>New thesis</Button>} />
      <EmptyState title="No theses yet">Write down why you bought, so you can be told when it stops being true.</EmptyState>
    </>
  );
  if ((await searchParams).admin !== undefined) return <AdminShell user={{ ...user, role: 'staff_engineer' }}>{body}</AdminShell>;
  return <AppShell user={user} allowance={allowance} unreadCount={3}>{body}</AppShell>;
}
