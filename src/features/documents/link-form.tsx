'use client';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { DocumentView } from '@/contracts';
import { errorText } from '@/features/copilot/http';
import { readLink, siteOf } from './send';

/** Paste the link of a PDF instead of downloading it and uploading it again. */
export function LinkForm({ companyId, onRead }: { companyId: string | null; onRead: (document: DocumentView) => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (reading) return;
    if (!url.trim()) return setError('Paste the link of a PDF first.');
    setError(null);
    setReading(siteOf(url.trim()));
    abort.current = new AbortController();
    try { onRead(await readLink(url.trim(), companyId, abort.current.signal)); setUrl(''); } catch (err) { if (!abort.current.signal.aborted) setError(errorText(err)); } finally { setReading(null); }
  };
  return (
    <form onSubmit={submit} noValidate className="max-w-xl space-y-3">
      <Field label="Link to a PDF" hint="From the company’s own website. We read it once and keep its text and the link, not the file." error={error}>
        <Input type="url" inputMode="url" autoComplete="off" value={url} readOnly={reading !== null} onChange={(e) => { setUrl(e.target.value); setError(null); }} placeholder="https://www.example.com/investors/q2-call.pdf" />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" pending={reading !== null}>Read this link</Button>
        {reading ? <><p role="status" className="text-sm text-ink-soft">Fetching it from {reading} and reading it. A long report takes up to a minute.</p><Button variant="quiet" size="sm" onClick={() => abort.current?.abort()}>Stop</Button></> : null}
      </div>
    </form>
  );
}
