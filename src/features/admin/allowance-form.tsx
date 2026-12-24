'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { api } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { text, useAdmin } from './use-admin';

export function AllowanceForm({ customerId }: { customerId: string }) {
  const admin = useAdmin();
  // One key per filled-in form, replaced after success or an edit, so pressing twice cannot add twice.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const submit = admin.submit(async (data, form) => {
    await api(`/api/admin/customers/${encodeURIComponent(customerId)}/allowance`, 'POST', { unit: text(data, 'unit'), delta: Number(text(data, 'delta')), reason: text(data, 'reason'), idempotencyKey: key });
    setKey(crypto.randomUUID());
    form.reset();
  }, 'Allowance changed');
  return (
    <form method="post" onSubmit={submit} onChange={() => setKey(crypto.randomUUID())} className="flex max-w-md flex-col gap-3">
      <Field label="What"><Select name="unit" options={[{ value: 'QUICK', label: 'Quick answers' }, { value: 'DEEP', label: 'Full reports' }]} /></Field>
      <Field label="Change" hint="A number to add, or a minus number to take away." required><Input name="delta" type="number" step="1" min={-10000} max={10000} className="tabular" /></Field>
      <Field label="Reason" hint="Recorded in the audit log. At least 5 characters." required><Input name="reason" minLength={5} maxLength={500} /></Field>
      <ErrorText>{admin.error}</ErrorText>
      <div><Button type="submit" pending={admin.pending} disabled={admin.disabled}>Change allowance</Button></div>
    </form>
  );
}
