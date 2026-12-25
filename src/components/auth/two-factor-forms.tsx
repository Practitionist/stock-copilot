'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { textLink } from '@/components/ui/styles';
import { QrCode } from '@/features/settings/qr-code';
import { authClient } from '@/lib/auth-client';
import { AuthForm, authErrorText, leaveFor, useAuthSubmit } from './form-parts';

const codeProps = { name: 'code', autoComplete: 'one-time-code', autoCapitalize: 'none', spellCheck: false } as const;

/** Second step of signing in. */
export function TwoFactorVerifyForm({ callbackURL }: { callbackURL: string }) {
  const [backup, setBackup] = useState(false);
  const form = useAuthSubmit(async (data) => {
    const code = String(data.get('code')).trim();
    const trustDevice = Boolean(data.get('trust'));
    const { error } = backup
      ? await authClient.twoFactor.verifyBackupCode({ code, trustDevice })
      : await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, ''), trustDevice });
    if (error) return authErrorText(error);
    return leaveFor(callbackURL);
  });
  return (
    <>
      <AuthForm {...form} submitLabel="Verify">
        {backup
          ? <Field key="backup" label="Backup code" required><Input {...codeProps} /></Field>
          : <Field key="totp" label="6-digit code" hint="Open your authenticator app and type the current code." required><Input {...codeProps} inputMode="numeric" className="tabular" /></Field>}
        <Checkbox name="trust" label="Do not ask on this device for 7 days" />
      </AuthForm>
      <button type="button" className={`mt-3 min-h-11 ${textLink}`} onClick={() => { setBackup(!backup); form.setError(null); }}>
        {backup ? 'Use your authenticator app instead' : 'Use a backup code instead'}
      </button>
    </>
  );
}

/** Turning two-factor on. Required for staff accounts before they get staff access. */
export function TwoFactorSetupForm({ callbackURL }: { callbackURL: string }) {
  const [setup, setSetup] = useState<{ uri: string; backupCodes: string[] } | null>(null);
  const start = useAuthSubmit(async (data) => {
    const { data: result, error } = await authClient.twoFactor.enable({ password: String(data.get('password')) });
    if (error) return authErrorText(error);
    const value = result as { totpURI?: string; backupCodes?: string[] } | null;
    if (!value?.totpURI) return 'Two-factor could not be started. Try again.';
    setSetup({ uri: value.totpURI, backupCodes: value.backupCodes ?? [] });
    return null;
  });
  const confirm = useAuthSubmit(async (data) => {
    const { error } = await authClient.twoFactor.verifyTotp({ code: String(data.get('code')).replace(/\s/g, '') });
    if (error) return authErrorText(error);
    return leaveFor(callbackURL);
  });
  if (!setup) {
    return (
      <AuthForm {...start} submitLabel="Continue">
        <Field label="Your password" required><Input type="password" name="password" autoComplete="current-password" /></Field>
      </AuthForm>
    );
  }
  const secret = new URL(setup.uri).searchParams.get('secret') ?? '';
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="mb-2">1. In your authenticator app, add an account and scan this.</p>
        <QrCode value={setup.uri} label="QR code for your authenticator app. The same key is written below." />
        <p className="mt-2 text-sm">Cannot scan? Type this key:</p>
        <p className="tabular my-2 rounded-md border border-rule-strong bg-surface p-3 font-mono break-all select-all">{secret}</p>
        <a href={setup.uri} className={textLink}>Open in an authenticator app on this device</a>
      </div>
      <div>
        <p>2. Save these backup codes somewhere safe. They are shown only once.</p>
        <ul className="tabular my-2 grid grid-cols-2 gap-x-4 font-mono text-sm">{setup.backupCodes.map((c) => <li key={c}>{c}</li>)}</ul>
        <Button variant="secondary" size="sm" onClick={() => void navigator.clipboard.writeText(setup.backupCodes.join('\n'))}>Copy codes</Button>
      </div>
      <AuthForm {...confirm} submitLabel="Turn on two-factor">
        <Field label="3. Type the current 6-digit code" required><Input {...codeProps} inputMode="numeric" className="tabular" /></Field>
      </AuthForm>
    </div>
  );
}
