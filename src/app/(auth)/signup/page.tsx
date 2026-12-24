import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { GoogleButton } from '@/components/auth/google-button';
import { SignupForm } from '@/components/auth/signup-form';
import { textLink } from '@/components/ui/styles';
import { carriedQuestion } from '@/features/landing/questions';
import { authCapabilities } from '@/server/auth/auth';
import { safeCallbackUrl } from '@/server/auth/callback-url';
import { getVisitor } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Create an account' };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const callbackURL = safeCallbackUrl((await searchParams).callbackUrl, '/welcome');
  if ((await getVisitor(await headers())).user) redirect(callbackURL);
  const can = authCapabilities();
  const question = carriedQuestion(callbackURL);
  return (
    <>
      <h1 className="text-3xl">Create an account</h1>
      <p className="mt-2 mb-6 text-ink-soft">The free plan needs no card.</p>
      {question ? <p className="mb-6 rounded-lg bg-sunken px-4 py-3 break-words"><span className="block text-sm text-ink-soft">Your question is kept. You ask it once you are in.</span>{question}</p> : null}
      {can.google ? (
        <div className="mb-4">
          <GoogleButton callbackURL={callbackURL} />
          <p className="text-sm text-ink-soft">With Google, you will be asked for the same consents after signing in.</p>
        </div>
      ) : null}
      <SignupForm callbackURL={callbackURL} emailVerification={can.email} />
      <p className="mt-6 text-ink-soft">Already have an account? <Link href={question ? `/login?callbackUrl=${encodeURIComponent(callbackURL)}` : '/login'} className={textLink}>Sign in</Link></p>
    </>
  );
}
