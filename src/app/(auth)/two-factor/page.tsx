import type { Metadata } from 'next';
import { TwoFactorSetupForm, TwoFactorVerifyForm } from '@/components/auth/two-factor-forms';
import { safeCallbackUrl } from '@/server/auth/callback-url';

export const metadata: Metadata = { title: 'Two-factor sign-in' };

export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<{ setup?: string; callbackUrl?: string }> }) {
  const { setup, callbackUrl } = await searchParams;
  const setting = setup === '1';
  const callbackURL = safeCallbackUrl(callbackUrl, setting ? '/admin' : '/home');
  return (
    <>
      <h1 className="text-3xl">{setting ? 'Turn on two-factor sign-in' : 'Enter your code'}</h1>
      <p className="mt-2 mb-6 text-ink-soft">
        {setting ? 'Staff accounts need a second step before admin pages open. You need an authenticator app on your phone.' : 'This is the second step of signing in.'}
      </p>
      {setting ? <TwoFactorSetupForm callbackURL={callbackURL} /> : <TwoFactorVerifyForm callbackURL={callbackURL} />}
    </>
  );
}
