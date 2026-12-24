import type { Metadata } from 'next';
import Link from 'next/link';
import { ResetPasswordForm } from '@/components/auth/password-forms';
import { textLink } from '@/components/ui/styles';

export const metadata: Metadata = { title: 'Set a new password', referrer: 'no-referrer' };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  return (
    <>
      <h1 className="mb-6 text-3xl">Set a new password</h1>
      {token && !error ? <ResetPasswordForm token={token} /> : (
        <p>This reset link is missing, expired or already used. <Link href="/forgot-password" className={textLink}>Ask for a new one</Link>.</p>
      )}
    </>
  );
}
