import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { textLink } from '@/components/ui/styles';
import { Section } from '@/features/settings/parts';
import { PreferencesForm, ProfileForm } from '@/features/settings/profile-forms';
import { PasswordForm, TwoFactorSettings } from '@/features/settings/security-forms';
import { Sessions } from '@/features/settings/sessions';
import { getAccount } from '@/server/auth/account';
import { requireUser } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Settings" description={<>Your data, consent and account deletion are under <Link href="/settings/privacy" className={textLink}>Privacy</Link>.</>} />
      <Suspense fallback={<SkeletonText lines={7} label="Loading your settings" />}><Settings userId={user.id} /></Suspense>
    </>
  );
}

async function Settings({ userId }: { userId: string }) {
  const account = await getAccount(userId);
  const hasPassword = account.signInMethods.includes('password');
  return (
    <>
      {account.user.role !== 'investor' && !account.user.twoFactorEnabled ? (
        <div className="mb-6 border-l-2 border-warn pl-3">
          <p className="font-semibold">Your admin access is waiting for two-factor sign-in</p>
          <p className="text-sm">You have been given a staff role. It does nothing until you turn on a second sign-in step.</p>
          <p><Link href="/two-factor?setup=1" className={`inline-flex min-h-11 items-center ${textLink}`}>Set up two-factor now</Link></p>
        </div>
      ) : null}
      <Section title="Profile">
        <p><span className="text-ink-soft">Email </span><span className="break-all">{account.user.email}</span></p>
        <ProfileForm name={account.user.name} />
      </Section>
      <Section title="Preferences"><PreferencesForm preferences={account.preferences} /></Section>
      <Section title="Password" description={hasPassword ? undefined : 'You sign in with Google, so there is no password to change here.'}>
        {hasPassword ? <PasswordForm /> : null}
      </Section>
      <Section title="Two-factor sign-in" description="A second step, so that a stolen password is not enough.">
        {hasPassword ? <TwoFactorSettings enabled={account.user.twoFactorEnabled} isStaff={account.user.role !== 'investor'} /> : <p>Two-factor needs a password account. Your Google account’s own two-step check protects this sign-in.</p>}
      </Section>
      <Section title="Where you are signed in"><Sessions /></Section>
    </>
  );
}
