'use client';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { DOCUMENT_TYPE_NAMES, DOCUMENT_TYPES, type DocumentChange, type DocumentType, type DocumentView } from '@/contracts';
import { errorText, request } from '@/features/copilot/http';

/** We work out what a document is from its text. This is where the person puts it right. */
export function CorrectDetails({ document: d }: { document: DocumentView }) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen} title="Correct the details" description="We worked these out from the text. Answers use them to tell your documents apart." trigger={<Button variant="secondary" size="sm">Correct the details</Button>}>{open ? <Form d={d} onDone={() => setOpen(false)} /> : null}</Dialog>;
}

function Form({ d, onDone }: { d: DocumentView; onDone: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(d.title);
  const [type, setType] = useState<DocumentType>(d.type);
  const [company, setCompany] = useState(d.company);
  const [name, setName] = useState(d.company && !d.company.id ? d.company.name : '');
  const [periodEnd, setPeriodEnd] = useState(d.periodEnd ?? '');
  const [date, setDate] = useState(d.date ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setError('Give it a name.');
    setPending(true);
    setError(null);
    const change: DocumentChange = { title: title.trim(), type, instrumentId: company?.id ?? null, ...(company?.id ? {} : { companyName: name.trim() || null }), periodEnd: periodEnd || null, date: date || null };
    try { await request(`/api/documents/${encodeURIComponent(d.id)}`, { method: 'PATCH', body: change }); onDone(); router.refresh(); } catch (err) { setError(errorText(err)); setPending(false); }
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Field label="Name"><Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Kind"><Select value={type} onChange={(e) => setType(e.target.value as DocumentType)} options={DOCUMENT_TYPES.map((t) => ({ value: t, label: DOCUMENT_TYPE_NAMES[t] }))} /></Field>
      {company?.id
        ? <p className="flex flex-wrap items-center gap-x-3"><span className="text-ink-soft">Company:</span><strong>{company.name}</strong><Button variant="quiet" size="sm" onClick={() => { setCompany(null); setName(''); }}>Change</Button></p>
        : <><CompanySearch hideLabel={false} label="Company in our list" placeholder="Company name or symbol" onSelect={(i) => setCompany({ id: i.id, name: i.name })} /><Field label="Or its name, when it is not in our list" optional><Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></Field></>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Period it is about, last day" optional><Input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} /></Field>
        <Field label="Date of the document" optional><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {error ? <p role="alert" className="text-sm font-semibold text-down">{error}</p> : null}
      <div className="flex justify-end gap-2"><DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose><Button type="submit" pending={pending}>Save</Button></div>
    </form>
  );
}
