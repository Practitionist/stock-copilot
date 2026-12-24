'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { textLink } from '@/components/ui/styles';
import { authClient } from '@/lib/auth-client';
import { AuthForm, authErrorText, useAuthSubmit } from './form-parts';

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const form = useAuthSubmit(async (data) => {
    const { error } = await authClient.requestPasswordReset({ email: String(data.get('email')).trim(), redirectTo: '/reset-password' });
    if (error) return authErrorText(error);
    setSent(true);
    return null;
  });
  // The same words whether or not the account exists.
  if (sent) return <p role="status">If an account uses that address, we have sent it a link to set a new password. The link works for one hour.</p>;
  return (
    <AuthForm {...form} submitLabel="Send reset link">
      <Field label="Email" required><Input type="email" name="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} /></Field>
    </AuthForm>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [done, setDone] = useState(false);
  const form = useAuthSubmit(async (data) => {
    const password = String(data.get('password'));
    if (password !== String(data.get('confirm'))) return 'The two passwords are different.';
    const { error } = await authClient.resetPassword({ newPassword: password, token });
    if (error) return authErrorText(error);
    setDone(true);
    return null;
  });
  if (done) return <p role="status">Your password is changed and other devices are signed out. <Link href="/login" className={textLink}>Sign in</Link>.</p>;
  return (
    <AuthForm {...form} submitLabel="Set new password">
      <Field label="New password" hint="At least 10 characters." required><Input type="password" name="password" autoComplete="new-password" minLength={10} maxLength={128} /></Field>
      <Field label="Type it again" required><Input type="password" name="confirm" autoComplete="new-password" minLength={10} maxLength={128} /></Field>
    </AuthForm>
  );
}
