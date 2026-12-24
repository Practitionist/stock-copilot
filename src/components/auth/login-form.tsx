'use client';
import Link from 'next/link';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { textLink } from '@/components/ui/styles';
import { authClient } from '@/lib/auth-client';
import { AuthForm, authErrorText, leaveFor, useAuthSubmit } from './form-parts';

export function LoginForm({ callbackURL }: { callbackURL: string }) {
  const form = useAuthSubmit(async (data) => {
    const { data: result, error } = await authClient.signIn.email({ email: String(data.get('email')).trim(), password: String(data.get('password')) });
    if (error) return authErrorText(error);
    // With two-factor on, the client plugin has already sent the browser to /two-factor.
    return result && 'twoFactorRedirect' in result ? null : leaveFor(callbackURL);
  });
  return (
    <AuthForm {...form} submitLabel="Sign in">
      <Field label="Email" required><Input type="email" name="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} /></Field>
      <Field label="Password" required><Input type="password" name="password" autoComplete="current-password" /></Field>
      <p className="-mt-2 text-sm"><Link href="/forgot-password" className={textLink}>Forgot your password?</Link></p>
    </AuthForm>
  );
}
