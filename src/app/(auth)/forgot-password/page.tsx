import type { Metadata } from 'next';
import Link from 'next/link';
import { ForgotPasswordForm } from '@/components/auth/password-forms';
import { textLink } from '@/components/ui/styles';
import { authCapabilities } from '@/server/auth/auth';

// Whether email works is a setting of the running site, so it must not be fixed at build time.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Forgot password' };

export default function ForgotPasswordPage() {
  return (
    <>
      <h1 className="mb-4 text-3xl">Forgot your password?</h1>
      {authCapabilities().email ? (
        <>
          <p className="mb-6 text-ink-soft">Type your email and we will send a link to set a new one.</p>
          <ForgotPasswordForm />
        </>
      ) : (
        <p>
          We cannot send emails yet, so a reset link is not available. To get back into your account, contact us through the{' '}
          <Link href="/legal/grievance" className={textLink}>grievance page</Link>. We will confirm it is you and set a temporary password.
        </p>
      )}
      <p className="mt-6"><Link href="/login" className={textLink}>Back to sign in</Link></p>
    </>
  );
}
