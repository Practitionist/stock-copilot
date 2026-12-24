'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { api } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { text, useAdmin } from './use-admin';

export interface CorrectionRow { id: string; title: string; description: string; affected: string | null; occurredAt: string; fixedAt: string | null; published: boolean }
const at = (day: string) => `${day}T00:00:00.000Z`;

export function CorrectionForm({ correction }: { correction?: CorrectionRow }) {
  const admin = useAdmin();
  const [sure, setSure] = useState(false);
  const submit = admin.submit(async (data, form) => {
    const body = {
      title: text(data, 'title'), description: text(data, 'description'), affected: text(data, 'affected') || null,
      occurredAt: at(text(data, 'occurredAt')), fixedAt: text(data, 'fixedAt') ? at(text(data, 'fixedAt')) : null, published: data.has('published'),
    };
    if (correction) await api(`/api/admin/corrections/${correction.id}`, 'PATCH', body);
    else { await api('/api/admin/corrections', 'POST', body); form.reset(); }
  }, 'Correction saved');
  return (
    <form method="post" onSubmit={submit} className="flex max-w-2xl flex-col gap-3">
      <Field label="What was wrong" required><Input name="title" defaultValue={correction?.title} minLength={5} maxLength={160} /></Field>
      <Field label="What happened and what we did" required><Textarea name="description" defaultValue={correction?.description} minLength={10} maxLength={5000} /></Field>
      <Field label="Who or what was affected" optional><Input name="affected" defaultValue={correction?.affected ?? ''} maxLength={500} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Happened on" required><Input type="date" name="occurredAt" defaultValue={correction?.occurredAt.slice(0, 10)} /></Field>
        <Field label="Fixed on" optional><Input type="date" name="fixedAt" defaultValue={correction?.fixedAt?.slice(0, 10) ?? ''} /></Field>
      </div>
      <Checkbox name="published" label="Show on the public corrections page" defaultChecked={correction?.published ?? false} />
      <ErrorText>{admin.error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant={correction ? 'secondary' : 'primary'} pending={admin.pending} disabled={admin.disabled}>{correction ? 'Save changes' : 'Add correction'}</Button>
        {correction ? <Button variant="danger" disabled={admin.disabled || admin.pending} onClick={() => (sure ? void admin.run(() => api(`/api/admin/corrections/${correction.id}`, 'DELETE'), 'Correction deleted') : setSure(true))}>{sure ? 'Confirm delete' : 'Delete'}</Button> : null}
      </div>
    </form>
  );
}
