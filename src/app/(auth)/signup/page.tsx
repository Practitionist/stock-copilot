import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { GoogleButton } from '@/components/auth/google-button';
import { SignupForm } from '@/components/auth/signup-form';
import { textLink } from '@/components/ui/styles';
import { authCapabilities } from '@/server/auth/auth';
import { safeCallbackUrl } from '@/server/auth/callback-url';
import { getVisitor } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Create an account' };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const callbackURL = safeCallbackUrl((await searchParams).callbackUrl, '/welcome');
  if ((await getVisitor(await headers())).user) redirect(callbackURL);
  const can = authCapabilities();
  return (
    <>
      <h1 className="text-3xl">Create an account</h1>
      <p className="mt-2 mb-6 text-ink-soft">The free plan needs no card.</p>
      {can.google ? (
        <div className="mb-4">
          <GoogleButton callbackURL={callbackURL} />
          <p className="text-sm text-ink-soft">With Google, you will be asked for the same consents after signing in.</p>
        </div>
      ) : null}
      <SignupForm callbackURL={callbackURL} emailVerification={can.email} />
      <p className="mt-6 text-ink-soft">Already have an account? <Link href="/login" className={textLink}>Sign in</Link></p>
    </>
  );
}
