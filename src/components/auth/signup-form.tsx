'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { textLink } from '@/components/ui/styles';
import { authClient } from '@/lib/auth-client';
import { NAME_MAX, NAME_TOO_LONG } from '@/server/auth/rules';
import { AuthForm, authErrorText, leaveFor, useAuthSubmit } from './form-parts';

/** Everyone new sets up first. Where they were heading is carried along and opened afterwards. */
const welcomeFor = (callbackURL: string) => (callbackURL === '/home' || callbackURL.startsWith('/welcome') ? '/welcome' : `/welcome?next=${encodeURIComponent(callbackURL)}`);

export function SignupForm({ callbackURL, emailVerification }: { callbackURL: string; emailVerification: boolean }) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useAuthSubmit(async (data) => {
    if (!data.get('terms')) return 'Accept the terms to create an account.';
    const name = String(data.get('name')).trim();
    if (name.length > NAME_MAX) return NAME_TOO_LONG(name.length);
    const email = String(data.get('email')).trim();
    // The boxes travel with the sign-up and are saved with the account (see server/auth/auth.ts).
    const consents = { terms: true, ai: Boolean(data.get('aiProcessing')) };
    const { error } = await authClient.signUp.email({ name, email, password: String(data.get('password')), callbackURL, ...{ consents } });
    if (error) return authErrorText(error);
    if (emailVerification) { setSentTo(email); return null; }
    return leaveFor(welcomeFor(callbackURL));
  });
  if (sentTo) return <p role="status">Check {sentTo} for a link to confirm your address, then sign in.</p>;
  return (
    <AuthForm {...form} submitLabel="Create account">
      <Field label="Your name" required><Input name="name" autoComplete="name" /></Field>
      <Field label="Email" required><Input type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} /></Field>
      <Field label="Password" hint="At least 10 characters." required><Input type="password" name="password" autoComplete="new-password" minLength={10} maxLength={128} /></Field>
      <div>
        <Checkbox name="terms" required label={<>I accept the <Link href="/legal/terms" target="_blank" className={textLink}>terms</Link> and have read the <Link href="/legal/privacy" target="_blank" className={textLink}>privacy notice</Link>.</>} />
        <Checkbox name="aiProcessing" label="Send my questions, and documents I ask about, to AI model providers to write answers (optional)." />
        <p className="pt-1 text-sm text-ink-soft">Without this, AI answers stay off. You can change it later in the privacy centre.</p>
      </div>
    </AuthForm>
  );
}
