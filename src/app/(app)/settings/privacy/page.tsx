import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { buttonClasses } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import { textLink } from '@/components/ui/styles';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { Consents } from '@/features/settings/consents';
import { DeleteAccount } from '@/features/settings/delete-account';
import { Section } from '@/features/settings/parts';
import { NomineeForm, RequestForm } from '@/features/settings/privacy-forms';
import { formatDate, formatNumber } from '@/lib/format';
import { getAccount } from '@/server/auth/account';
import { requireUser } from '@/server/auth/session';
import { policy } from '@/server/policy';
import { RETENTION, getPrivacyOverview } from '@/server/privacy';
import { yearsFor } from '@/server/privacy/retention';

export const metadata: Metadata = { title: 'Privacy' };

const TYPE: Record<string, string> = { EXPORT: 'Download', CORRECTION: 'Correction', ERASURE: 'Deletion', GRIEVANCE: 'Grievance' };
const STATUS: Record<string, string> = { RECEIVED: 'Received', IN_PROGRESS: 'Being worked on', COMPLETED: 'Done', REJECTED: 'Not accepted', CANCELLED: 'Cancelled' };

export default async function PrivacyPage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Privacy" description={<>See, download, correct and delete what we hold about you. The full notice is in the <Link href="/legal/privacy" className={textLink}>privacy policy</Link>. <Link href="/settings" className={textLink}>Back to settings</Link></>} />
      <Suspense fallback={<SkeletonText lines={7} label="Loading what we hold about you" />}><Privacy userId={user.id} /></Suspense>
    </>
  );
}

async function Privacy({ userId }: { userId: string }) {
  const [overview, account] = await Promise.all([getPrivacyOverview(userId), getAccount(userId)]);
  const { registered } = policy();
  return (
    <>
      <Section title="What we hold and why">
        <ul>
          {overview.categories.map((c) => (
            <li key={c.id} className="border-b border-rule py-3">
              <p className="flex items-baseline justify-between gap-3"><span className="font-semibold">{c.label}</span><span className="tabular shrink-0 text-sm text-ink-soft">{formatNumber(c.count, 0)} {c.count === 1 ? 'record' : 'records'}</span></p>
              <p className="text-sm">{c.purpose}.</p>
              <p className="text-sm text-ink-soft">{c.retention}</p>
              <p className="text-sm text-ink-soft">Handled by: {c.processors.join(', ')}.</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Download your data" description="One file with everything we hold about you. Passwords, sign-in keys and the original files you uploaded are left out; the file says so.">
        <div><a href="/api/privacy/export" download className={buttonClasses('primary')}>Download my data</a></div>
      </Section>

      <Section title="Your consent" description="Turning something off takes effect at once.">
        <Consents initial={overview.consents} />
      </Section>

      <Section title="Correct something" description="Your name and preferences can be changed in Settings. For anything else that is wrong or incomplete, tell us here.">
        <RequestForm type="CORRECTION" label="What is wrong, and what should it say?" hint="At least 10 characters." submit="Ask for a correction" />
      </Section>

      <Section title="Complain about how we handle your data" description="If we do not put it right, you can then go to the Data Protection Board of India.">
        <RequestForm type="GRIEVANCE" label="What happened?" hint="At least 10 characters. Do not include passwords or card numbers." submit="Send grievance" />
      </Section>

      <Section title="Your requests">
        {overview.requests.length === 0 ? <p className="text-ink-soft">No requests yet.</p> : (
          <Table stack caption="Your requests" hideCaption>
            <THead><Tr><Th>Request</Th><Th>Status</Th><Th>Sent</Th><Th>Answer due by</Th></Tr></THead>
            <TBody>
              {overview.requests.map((r) => (
                <Tr key={r.id}>
                  <Th scope="row" className="font-normal">{TYPE[r.type] ?? r.type}</Th>
                  <Td label="Status"><Badge tone={r.status === 'COMPLETED' ? 'up' : 'neutral'}>{STATUS[r.status] ?? r.status}</Badge></Td>
                  <Td label="Sent">{formatDate(r.createdAt)}</Td>
                  <Td label="Answer due by">{r.status === 'COMPLETED' ? 'Answered' : formatDate(r.dueAt)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Section>

      <Section title="Nominee" description="Someone who can exercise these rights for you if you die or become unable to.">
        <NomineeForm nominee={overview.nominee} />
      </Section>

      <Section id="delete" title="Delete your account" description="This removes your account, theses, holdings, watchlists, questions and uploaded documents. It cannot be undone, and any paid plan stops. Download your data first if you want a copy.">
        <div className="border-l-2 border-warn pl-3">
          <h3 className="text-lg">What we have to keep, and why</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {Object.values(RETENTION).map((rule) => {
              const years = yearsFor(rule, registered);
              return (
                <li key={rule.id}>
                  <span className="font-semibold">{rule.label}, {years} {years === 1 ? 'year' : 'years'}.</span> {rule.keeps} <span className="text-ink-soft">Why: {rule.basis}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <DeleteAccount hasPassword={account.signInMethods.includes('password')} />
      </Section>
    </>
  );
}
