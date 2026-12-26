'use client';
import { focusNext } from '@/components/ui/focus-next';
import { useState, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { textLink } from '@/components/ui/styles';
import { useToast } from '@/components/ui/toast';
import { useHydrated } from '@/components/shell/use-hydrated';
import { authClient } from '@/lib/auth-client';
import { SESSIONS_CHANGED } from './sessions';
import { useAction } from './client';
import { ErrorText } from './parts';
import { QrCode } from './qr-code';

const fail = (error: { code?: string; message?: string } | null, fallback: string) => {
  if (!error) return;
  if (error.code === 'INVALID_PASSWORD') throw new Error('That password is not correct.');
  if (error.code === 'INVALID_CODE') throw new Error('That code is not correct. Codes change every 30 seconds, so try the current one.');
  throw new Error(error.message || fallback);
};

function useSubmit(run: (data: FormData, form: HTMLFormElement) => Promise<void>) {
  const action = useAction();
  const hydrated = useHydrated();
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    void action.run(() => run(new FormData(form), form));
  };
  return { ...action, onSubmit, disabled: !hydrated };
}

export function PasswordForm() {
  const toast = useToast();
  const form = useSubmit(async (data, element) => {
    const { error } = await authClient.changePassword({ currentPassword: String(data.get('current')), newPassword: String(data.get('next')), revokeOtherSessions: true });
    fail(error, 'Your password could not be changed.');
    element.reset();
    window.dispatchEvent(new Event(SESSIONS_CHANGED));
    toast({ title: 'Password changed', description: 'You have been signed out everywhere else.' });
  });
  return (
    <form method="post" onSubmit={form.onSubmit} className="flex max-w-md flex-col gap-3">
      <Field label="Current password" required><Input type="password" name="current" autoComplete="current-password" /></Field>
      <Field label="New password" hint="At least 10 characters." required><Input type="password" name="next" autoComplete="new-password" minLength={10} maxLength={128} /></Field>
      <ErrorText>{form.error}</ErrorText>
      <div><Button type="submit" variant="secondary" pending={form.pending} disabled={form.disabled}>Change password</Button></div>
    </form>
  );
}

function TurnOn({ onDone }: { onDone: () => void }) {
  const [setup, setSetup] = useState<{ uri: string; backupCodes: string[] } | null>(null);
  const start = useSubmit(async (data) => {
    const { data: result, error } = await authClient.twoFactor.enable({ password: String(data.get('password')) });
    fail(error, 'Two-factor could not be started.');
    const value = result as { totpURI?: string; backupCodes?: string[] } | null;
    if (!value?.totpURI) throw new Error('Two-factor could not be started. Please try again.');
    setSetup({ uri: value.totpURI, backupCodes: value.backupCodes ?? [] });
    focusNext(() => document.getElementById('two-factor-steps'));
  });
  const confirm = useSubmit(async (data) => {
    const { error } = await authClient.twoFactor.verifyTotp({ code: String(data.get('code')).replace(/\s/g, '') });
    fail(error, 'That code did not work.');
    onDone();
  });
  if (!setup) {
    return (
      <form method="post" onSubmit={start.onSubmit} className="flex max-w-md flex-col gap-3">
        <Field label="Your password" hint="Needed to start setting up." required><Input type="password" name="password" autoComplete="current-password" /></Field>
        <ErrorText>{start.error}</ErrorText>
        <div><Button type="submit" variant="secondary" pending={start.pending} disabled={start.disabled}>Set up two-factor</Button></div>
      </form>
    );
  }
  const secret = new URL(setup.uri).searchParams.get('secret') ?? '';
  return (
    <ol id="two-factor-steps" className="flex max-w-md list-decimal flex-col gap-5 pl-5">
      <li>
        <p className="mb-2">Scan this with your authenticator app.</p>
        <QrCode value={setup.uri} label="QR code for your authenticator app. The same key is written below." />
        <p className="mt-2 text-sm">Cannot scan? Type this key:</p>
        <p className="tabular rounded-md border border-rule-strong bg-surface p-3 font-mono break-all select-all">{secret}</p>
        <a href={setup.uri} className={`inline-flex min-h-11 items-center ${textLink}`}>Open in an app on this device</a>
      </li>
      <li>
        <p>Save these backup codes somewhere safe. They are shown only once.</p>
        <ul className="tabular my-2 grid grid-cols-2 gap-x-4 font-mono text-sm">{setup.backupCodes.map((c) => <li key={c}>{c}</li>)}</ul>
        <Button variant="secondary" size="sm" onClick={() => void navigator.clipboard.writeText(setup.backupCodes.join('\n'))}>Copy codes</Button>
      </li>
      <li>
        <form method="post" onSubmit={confirm.onSubmit} className="flex flex-col gap-3">
          <Field label="Type the current 6-digit code" required><Input name="code" inputMode="numeric" autoComplete="one-time-code" className="tabular" /></Field>
          <ErrorText>{confirm.error}</ErrorText>
          <div><Button type="submit" pending={confirm.pending} disabled={confirm.disabled}>Turn on two-factor</Button></div>
        </form>
      </li>
    </ol>
  );
}

export function TwoFactorSettings({ enabled, isStaff }: { enabled: boolean; isStaff: boolean }) {
  const off = useSubmit(async (data) => {
    const { error } = await authClient.twoFactor.disable({ password: String(data.get('password')) });
    fail(error, 'Two-factor could not be turned off.');
    window.location.reload();
  });
  if (!enabled) return <><p><Badge tone="neutral">Off</Badge></p><TurnOn onDone={() => window.location.reload()} /></>;
  return (
    <>
      <p><Badge tone="up">On</Badge> A code from your authenticator app is asked for when you sign in.</p>
      <form method="post" onSubmit={off.onSubmit} className="flex max-w-md flex-col gap-3">
        <Field label="Your password" hint={isStaff ? 'Turning this off also removes your admin access until you turn it on again.' : 'Needed to turn two-factor off.'} required>
          <Input type="password" name="password" autoComplete="current-password" />
        </Field>
        <ErrorText>{off.error}</ErrorText>
        <div><Button type="submit" variant="danger" pending={off.pending} disabled={off.disabled}>Turn off two-factor</Button></div>
      </form>
    </>
  );
}
