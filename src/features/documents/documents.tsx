'use client';
import { focusNext } from '@/components/ui/focus-next';
import { useRowFocus } from '@/components/ui/use-row-focus';
import { FileText } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { DOCUMENT_TYPE_NAMES, MAX_ASKED_DOCUMENTS, type DocumentType, type DocumentView, type InstrumentRef } from '@/contracts';
import { errorText, request } from '@/features/copilot/http';
import { formatDate } from '@/lib/format';
import { backToQuestion } from './add-report';
import { askHref } from './opening-view';
import { maxMb, sendDocument, viewDocument, type Phase, type UploadConfig } from './send';

const nameOf = (f: File | null) => (f ? f.name.replace(/\.pdf$/i, '').slice(0, 200) : '');

export function UploadForm({ company: initial, config, from, onAdded }: { company: InstrumentRef | null; config: UploadConfig; /** The conversation that sent the person here. The next step then opens by itself, and leads back to it. */ from?: string | null; /** In the chat, which goes on with the document at once. */ onAdded?: (document: DocumentView) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [company, setCompany] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const busy = phase.name !== 'idle';
  // Leaving now would lose the file, so the browser asks first.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  const choose = (f: File | null) => {
    setError(null);
    // A name we filled in belongs to the earlier file. One the person typed stays.
    const typed = title !== '' && title !== nameOf(file);
    setFile(f);
    if (!typed) setTitle(nameOf(f));
  };
  const unusable = !file ? null
    : file.size > config.maxBytes ? `This file is ${(file.size / 1024 / 1024).toFixed(0)} MB. The limit is ${maxMb(config)} MB.`
      : !/\.pdf$/i.test(file.name) && file.type !== 'application/pdf' ? 'Choose a PDF file.' : null;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return setError('Choose a PDF file.');
    if (unusable || busy) return;
    setError(null);
    abort.current = new AbortController();
    setPhase({ name: 'sending', percent: 0 });
    try {
      const id = await sendDocument({ file, title: title.trim() || nameOf(file), instrumentId: company?.id ?? null }, config, setPhase, abort.current.signal);
      if (from) return router.push(company && !company.coverage ? `/documents/${encodeURIComponent(id)}/figures?from=${encodeURIComponent(from)}` : backToQuestion(from));
      if (onAdded) return onAdded(await viewDocument(id));
      toast({ title: 'Uploaded and read', description: 'Open it below to see what is in it, or ask about it.' });
      setFile(null);
      setTitle('');
      if (input.current) input.current.value = '';
      // The button has nothing left to send, so the keyboard moves to what it just made.
      focusNext(() => document.querySelector(`a[href="/documents/${CSS.escape(id)}"]`));
      router.refresh();
    } catch (err) {
      if (!abort.current.signal.aborted) setError(errorText(err));
    } finally { setPhase({ name: 'idle' }); }
  };
  if (!config.available) return <p className="border-y border-rule py-4 text-ink-soft">Uploads are not switched on for this site yet. Documents you already uploaded stay available below.</p>;
  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-4">
      <Field label="Report" hint={`A PDF with text in it, up to ${maxMb(config)} MB and 1,000 pages. Scanned pages cannot be read yet.`} error={unusable ?? error}>
        <Input ref={input} type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(e) => choose(e.target.files?.[0] ?? null)} className="file:mr-3 file:rounded-sm file:border-0 file:bg-pen-wash file:px-2 file:py-1 file:font-semibold file:text-pen" />
      </Field>
      {company
        ? <p className="flex flex-wrap items-center gap-x-3"><span className="text-ink-soft">Company:</span><strong>{company.name}</strong><Button variant="quiet" size="sm" disabled={busy} onClick={(e) => { const form = e.currentTarget.form; setCompany(null); focusNext(() => form?.querySelector('[role=combobox]')); }}>Change</Button></p>
        : <CompanySearch hideLabel={false} label="Company it belongs to (optional)" placeholder="Company name or symbol" onSelect={(c) => { setCompany(c); focusNext(() => input.current); }} />}
      <Field label="Name" optional><Input maxLength={200} value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} placeholder="Annual report 2026" /></Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" pending={busy} disabled={!file || unusable !== null}>Upload</Button>
        {phase.name === 'sending' ? <Button variant="quiet" onClick={() => abort.current?.abort()}>Stop</Button> : null}
        {!company && file ? <p className="text-sm text-ink-soft">We look for the company in the document. You can correct it afterwards.</p> : null}
      </div>
      {busy ? (
        <div>
          <progress className="h-2 w-full accent-pen" aria-label="Upload progress" max={100} {...(phase.name === 'sending' ? { value: phase.percent } : {})} />
          <p role="status" className="text-sm text-ink-soft">{phase.name === 'sending' ? (phase.percent < 100 ? 'Sending the file' : 'Sent') : 'Reading the pages. A long report takes up to a minute.'}</p>
          <p className="text-sm">Keep this tab open until it finishes.</p>
        </div>
      ) : null}
    </form>
  );
}

export interface DocumentRow { id: string; title: string; type: DocumentType; periodEnd: string | null; /** Of a company that is not in our list. */ companyName: string | null; /** We hold no file of a document read from a link, only its text. */ sourceUrl: string | null; hasFile: boolean; status: string; error: string | null; uploadedAt: string | null; company: InstrumentRef | null; /** Reading of its figures. Null when nobody asked for one, 'COVERED' when we hold the accounts already. */ figures: 'READING' | 'REVIEW' | 'CONFIRMED' | 'FAILED' | 'COVERED' | null }
const FIGURES = { READING: 'Reading figures', REVIEW: 'Check its figures', CONFIRMED: 'Figures in use', FAILED: 'Figures not read' } as const;
const STATUS: Record<string, { word: string; tone: BadgeTone }> = { INDEXED: { word: 'Ready', tone: 'up' }, FAILED: { word: 'Could not be read', tone: 'down' } };

export function DocumentList({ documents }: { documents: DocumentRow[] }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const ready = documents.filter((d) => d.status === 'INDEXED'), full = chosen.length >= MAX_ASKED_DOCUMENTS;
  const kept = chosen.filter((id) => ready.some((d) => d.id === id));
  return (
    <>
      {ready.length > 1 ? (
        <div className="mb-2 flex min-h-11 flex-wrap items-center gap-3 text-sm">
          <p role="status" className="text-ink-soft">{kept.length ? `${kept.length} chosen${full ? `, the most at once` : ''}` : 'Tick two or more to ask about them together.'}</p>
          {kept.length > 1 ? <LinkButton href={askHref(kept)} size="sm">Ask about these {kept.length} together</LinkButton> : null}
        </div>
      ) : null}
      <ul className="divide-y divide-rule border-y border-rule">
        {documents.map((d) => {
          const status = STATUS[d.status] ?? { word: 'Being read', tone: 'neutral' as const }, done = d.status === 'INDEXED', href = `/documents/${encodeURIComponent(d.id)}`;
          // Figures come from yearly accounts. A call or a set of slides has none we can use.
          const hasAccounts = d.figures !== 'COVERED' && (d.figures !== null || !['TRANSCRIPT', 'PRESENTATION'].includes(d.type));
          return (
            <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              {ready.length > 1 ? <label className="-m-2.5 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center"><input type="checkbox" className="size-4 accent-pen" aria-label={`Choose ${d.title}`} disabled={!done || (full && !chosen.includes(d.id))} checked={kept.includes(d.id)} onChange={(e) => setChosen(e.target.checked ? [...kept, d.id] : kept.filter((x) => x !== d.id))} /></label> : <FileText aria-hidden className="hidden size-5 shrink-0 text-ink-faint sm:block" />}
              <div className="min-w-0 flex-1 basis-64">
                <p className="flex flex-wrap items-center gap-2">{done ? <Link href={href} className="min-w-0 font-semibold break-words hover:text-pen hover:underline">{d.title}</Link> : <span className="min-w-0 font-semibold break-words">{d.title}</span>}<Badge tone={status.tone}>{status.word}</Badge></p>
                <p className="text-[13px] text-ink-faint">{[DOCUMENT_TYPE_NAMES[d.type], d.company?.name ?? d.companyName ?? 'No company found', d.periodEnd ? `period to ${formatDate(d.periodEnd)}` : null, d.uploadedAt ? `added ${formatDate(d.uploadedAt)}` : null].filter(Boolean).join(' · ')}</p>
                {d.status === 'FAILED' && d.error ? <p className="text-sm text-ink-soft">{d.error}</p> : null}
              </div>
              <div className="flex flex-wrap gap-1">
                {done && hasAccounts ? <LinkButton size="sm" variant="secondary" href={`${href}/figures`}>{d.figures && d.figures !== 'COVERED' ? FIGURES[d.figures] : 'Get its figures'}<span className="sr-only">: {d.title}</span></LinkButton> : null}
                {done ? <LinkButton size="sm" variant="secondary" href={askHref([d.id])}>Ask about it<span className="sr-only">: {d.title}</span></LinkButton> : null}
                {d.hasFile ? <a href={`/api/documents/${encodeURIComponent(d.id)}/file`} className={rowLink}>Download<span className="sr-only"> {d.title}</span></a> : d.sourceUrl ? <a href={d.sourceUrl} target="_blank" rel="noreferrer" className={rowLink}>Open the original<span className="sr-only"> for {d.title}, in a new tab</span></a> : null}
                <DeleteDocument {...d} />
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
const rowLink = 'inline-flex min-h-11 items-center px-3 text-sm font-semibold text-pen hover:underline sm:min-h-8';

export function DeleteDocument({ id, title, then }: Pick<DocumentRow, 'id' | 'title'> & { /** Where to go afterwards, when its own page is open. */ then?: string }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const trigger = useRef<HTMLButtonElement>(null);
  const moveOn = useRowFocus();
  return (
    <Dialog
      open={open} onOpenChange={setOpen} title="Delete this document?" description="This cannot be undone. The text, the file or link and any figures you confirmed from it are removed for good. In saved answers, notes, theses and shared boards, everything that rests on it goes too: quotes, sentences in any words and results, also where another source is named beside it. Your own questions stay. A copy you made outside this site stays where it is."
      trigger={<Button ref={trigger} data-removes-row variant="quiet" size="sm" aria-label={`Delete ${title}`}>Delete</Button>}
      footer={<><DialogClose render={<Button variant="secondary" />}>Keep it</DialogClose><Button variant="danger" pending={pending} onClick={async () => {
        setPending(true);
        if (trigger.current) moveOn(trigger.current);
        try { await request(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }); setOpen(false); if (then) router.push(then); router.refresh(); } catch (e) { toast({ title: 'Not deleted', description: errorText(e), tone: 'error' }); } finally { setPending(false); }
      }}>Delete</Button></>}
    ><p className="break-words">{title}</p></Dialog>
  );
}
