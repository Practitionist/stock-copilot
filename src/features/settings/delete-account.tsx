'use client';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import type { ErasureReport } from '@/server/privacy';
import { api, useAction } from './client';
import { DELETED_KEY } from './deleted-report';
import { ErrorText } from './parts';

const PHRASE = 'DELETE MY ACCOUNT';

export function DeleteAccount({ hasPassword }: { hasPassword: boolean }) {
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const action = useAction();
  const hydrated = useHydrated();
  const early = useEarlyInput();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setDeleting(true);
    void action.run(async () => {
      const report = await api<ErasureReport>('/api/privacy/erase', 'POST', { confirm: typed, ...(hasPassword ? { password } : {}) });
      // A page of its own, outside the signed-in frame. The report is handed over in this tab only: nobody else can ask for it.
      try { sessionStorage.setItem(DELETED_KEY, JSON.stringify(report)); } catch { /* the page then says less */ }
      window.location.replace('/account-deleted');
    }).then((done) => { if (!done) setDeleting(false); });
  };
  return (
    <form ref={early} method="post" onSubmit={submit} className="flex max-w-md flex-col gap-3">
      <Field label={`Type ${PHRASE} to confirm`} required><Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} disabled={deleting} /></Field>
      {hasPassword ? <Field label="Your password" required><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" disabled={deleting} /></Field>
        : <p className="text-sm text-ink-soft">You sign in with Google. If you signed in more than ten minutes ago, sign out and in again first.</p>}
      <ErrorText>{action.error}</ErrorText>
      <p role="status" className="empty:hidden">{deleting ? 'Deleting your account, your files and everything you wrote. Nobody can sign in to it any more. This takes a few seconds; keep this page open.' : null}</p>
      <div><Button type="submit" variant="danger" pending={action.pending || deleting} disabled={!hydrated || typed !== PHRASE || (hasPassword && !password)}>Delete my account</Button></div>
    </form>
  );
}
