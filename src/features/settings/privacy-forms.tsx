'use client';
import { focusNext } from '@/components/ui/focus-next';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import { formatDate } from '@/lib/format';
import { api, useAction } from './client';
import { ErrorText } from './parts';

export function RequestForm({ type, label, hint, submit }: { type: 'CORRECTION' | 'GRIEVANCE'; label: string; hint: string; submit: string }) {
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const action = useAction();
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const details = String(new FormData(form).get('details'));
    void action.run(async () => {
      const { request } = await api<{ request: { dueAt: string } }>('/api/privacy/requests', 'POST', { type, details });
      form.reset();
      toast({ title: 'Received', description: `We will answer by ${formatDate(request.dueAt)}.` });
      router.refresh();
    });
  };
  return (
    <form method="post" onSubmit={send} className="flex max-w-xl flex-col gap-3">
      <Field label={label} hint={hint} required><Textarea name="details" minLength={10} maxLength={2000} /></Field>
      <ErrorText>{action.error}</ErrorText>
      <div><Button type="submit" variant="secondary" pending={action.pending} disabled={!hydrated}>{submit}</Button></div>
    </form>
  );
}

export function NomineeForm({ nominee }: { nominee: { name: string; contact: string } | null }) {
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const action = useAction();
  const early = useEarlyInput();
  const [name, setName] = useState(nominee?.name ?? '');
  const [contact, setContact] = useState(nominee?.contact ?? '');
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void action.run(async () => {
      await api('/api/privacy/nominee', 'PUT', { name, contact });
      toast({ title: 'Nominee saved' });
      router.refresh();
    });
  };
  const remove = () => action.run(async () => {
    await api('/api/privacy/nominee', 'DELETE');
    setName(''); setContact('');
    toast({ title: 'Nominee removed' });
    router.refresh();
  });
  return (
    <form ref={early} method="post" onSubmit={save} className="flex max-w-md flex-col gap-3">
      <Field label="Nominee’s name" required><Input name="name" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={120} /></Field>
      <Field label="How to reach them" hint="Email or phone number." required><Input name="contact" value={contact} onChange={(e) => setContact(e.target.value)} minLength={5} maxLength={200} /></Field>
      <ErrorText>{action.error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" pending={action.pending} disabled={!hydrated}>Save nominee</Button>
        {nominee ? <Button variant="quiet" onClick={(e) => { const form = e.currentTarget.form; focusNext(() => form?.querySelector('input')); void remove(); }}>Remove</Button> : null}
      </div>
    </form>
  );
}
