import type { Metadata } from 'next';
import Link from 'next/link';
import { ForgotPasswordForm } from '@/components/auth/password-forms';
import { contact } from '@/components/public/contact';
import { textLink } from '@/components/ui/styles';
import { authCapabilities } from '@/server/auth/auth';

// Whether email works is a setting of the running site, so it must not be fixed at build time.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Forgot password' };

export default function ForgotPasswordPage() {
  const writeTo = contact();
  return (
    <>
      <h1 className="mb-4 text-3xl">Forgot your password?</h1>
      {authCapabilities().email ? (
        <>
          <p className="mb-6 text-ink-soft">Type your email and we will send a link to set a new one.</p>
          <ForgotPasswordForm />
        </>
      ) : (
        writeTo ? <p>We cannot send emails yet, so there is no reset link. {writeTo}. We will confirm it is you and set a temporary password.</p>
          : <p>A password cannot be reset yet on this test version: we cannot send emails, and no contact address is published. If you cannot remember it, you can create a new account with another email address.</p>
      )}
      <p className="mt-6"><Link href="/login" className={textLink}>Back to sign in</Link></p>
    </>
  );
}
