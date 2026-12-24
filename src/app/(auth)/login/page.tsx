import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { GoogleButton } from '@/components/auth/google-button';
import { LoginForm } from '@/components/auth/login-form';
import { textLink } from '@/components/ui/styles';
import { safeCallbackUrl } from '@/server/auth/callback-url';
import { authCapabilities } from '@/server/auth/auth';
import { getVisitor } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const callbackURL = safeCallbackUrl((await searchParams).callbackUrl);
  if ((await getVisitor(await headers())).user) redirect(callbackURL);
  return (
    <>
      <h1 className="mb-6 text-3xl">Sign in</h1>
      {authCapabilities().google ? <div className="mb-4"><GoogleButton callbackURL={callbackURL} /></div> : null}
      <LoginForm callbackURL={callbackURL} />
      <p className="mt-6 text-ink-soft">New here? <Link href="/signup" className={textLink}>Create an account</Link></p>
    </>
  );
}
