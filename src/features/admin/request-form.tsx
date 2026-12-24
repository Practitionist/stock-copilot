'use client';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { api } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { text, useAdmin } from './use-admin';

export function RequestUpdateForm({ id }: { id: string }) {
  const admin = useAdmin();
  const submit = admin.submit((data) => api(`/api/admin/privacy-requests/${id}`, 'PATCH', { status: text(data, 'status'), note: text(data, 'note') }), 'Request updated');
  return (
    <form method="post" onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <Field label="New status"><Select name="status" options={[{ value: 'IN_PROGRESS', label: 'Being worked on' }, { value: 'COMPLETED', label: 'Done' }, { value: 'REJECTED', label: 'Not accepted' }]} /></Field>
      <Field label="What was done" required className="min-w-0 flex-[1_1_14rem]"><Input name="note" minLength={5} maxLength={1000} /></Field>
      <Button type="submit" variant="secondary" pending={admin.pending} disabled={admin.disabled}>Update</Button>
      <div className="basis-full"><ErrorText>{admin.error}</ErrorText></div>
    </form>
  );
}

export function RetryWebhook({ id }: { id: string }) {
  const admin = useAdmin();
  return (
    <>
      <Button variant="secondary" size="sm" pending={admin.pending} disabled={admin.disabled} onClick={() => void admin.run(() => api(`/api/admin/webhooks/${encodeURIComponent(id)}/retry`, 'POST'), 'Processed again')}>Retry</Button>
      <ErrorText>{admin.error}</ErrorText>
    </>
  );
}
