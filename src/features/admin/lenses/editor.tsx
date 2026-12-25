'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { textLink } from '@/components/ui/styles';
import { useToast } from '@/components/ui/toast';
import { useHydrated } from '@/components/shell/use-hydrated';
import { api, useAction } from '@/features/settings/client';
import { ErrorText, Section } from '@/features/settings/parts';
import { formatDateTime } from '@/lib/format';
import { plural } from '@/lib/plural';
import { diffLines } from './diff';
import type { LensDetail, LensVersionView } from '@/server/lenses';
import { TestReport } from './test-report';

const STATUS = { DRAFT: ['Not checked', 'neutral'], TESTING: ['Being checked', 'neutral'], PASSED: ['Passed', 'up'], FAILED: ['Failed', 'down'] } as const;

const HISTORY: Record<string, string> = { 'lens.created': 'Created', 'lens.version_added': 'New version saved', 'lens.tested': 'Checked', 'lens.activated': 'Made live', 'lens.rolled_back': 'Went back to an earlier version', 'lens.deactivated': 'Taken offline' };

function Diff({ before, after }: { before: string; after: string }) {
  const lines = diffLines(before, after);
  if (lines.every((l) => l.kind === 'same')) return <p className="text-sm text-ink-soft">No difference from the live version.</p>;
  return (
    <ul className="border border-rule font-mono text-sm break-words">
      {lines.map((l, i) => (
        <li key={i} className={l.kind === 'added' ? 'bg-up-wash px-2' : l.kind === 'removed' ? 'bg-down-wash px-2' : 'px-2'}>
          <span aria-hidden>{l.kind === 'added' ? '+ ' : l.kind === 'removed' ? '− ' : '  '}</span>
          {l.kind === 'same' ? null : <span className="sr-only">{l.kind === 'added' ? 'Added: ' : 'Removed: '}</span>}
          {l.text || ' '}
        </li>
      ))}
    </ul>
  );
}

export function LensEditor({ lens }: { lens: LensDetail }) {
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const active = lens.versions.find((v) => v.active) ?? null;
  const latest = lens.versions[0];
  const [selectedId, setSelected] = useState(latest?.id ?? '');
  const selected = lens.versions.find((v) => v.id === selectedId) ?? latest;
  const [text, setText] = useState(latest?.body ?? '');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const base = `/api/lenses/${encodeURIComponent(lens.id)}`;
  const save = useAction();
  const act = useAction();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save.run(async () => {
      const saved = await api<LensDetail>(`${base}/versions`, 'POST', { body: text, ...(note.trim() ? { note } : {}) });
      setNote(''); setSelected('');
      toast({ title: `Saved as version ${saved.latestVersion}`, description: 'Check it before making it live.' });
      router.refresh();
    });
  };
  const test = (v: LensVersionView) => act.run(async () => {
    const after = await api<LensDetail>(`${base}/versions/${v.id}/test`, 'POST');
    const status = after.versions.find((x) => x.id === v.id)?.status;
    toast(status === 'PASSED' ? { title: `Version ${v.version} passed` } : status === 'FAILED' ? { title: `Version ${v.version} failed`, tone: 'error' } : { title: `Version ${v.version} was not fully checked`, tone: 'error' });
    router.refresh();
  });
  const activate = (v: LensVersionView) => act.run(async () => {
    await api(`${base}/versions/${v.id}/activate`, 'POST', { reason });
    setReason('');
    toast({ title: `Version ${v.version} is now live` });
    router.refresh();
  });
  const deactivate = () => act.run(async () => {
    await api(`${base}/deactivate`, 'POST', { reason });
    setReason('');
    toast({ title: 'This guide is no longer live' });
    router.refresh();
  });
  const rollback = active && selected && selected.version < active.version;

  return (
    <>
      <p className="mb-6">{active ? <>Version {active.version} is live. Customers can choose it.</> : <><Badge tone="warn">Not live</Badge> Customers cannot choose this guide yet.</>} To see how it changes an answer, <Link href={`/admin/test-questions?guide=${encodeURIComponent(lens.id)}#samples`} className={textLink}>ask a test question with it</Link>. That works before it is live.</p>
      <Section title="Edit" description="Saving makes a new version. Earlier versions are never changed.">
        <form method="post" onSubmit={submit} className="flex flex-col gap-3">
          <Field label="Guide text" hint="Say what to look at first and why. It cannot change the safety rules. Do not name real investors, and do not ask whether to buy or sell."><Textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} maxLength={6000} /></Field>
          <Field label="What changed" optional><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></Field>
          <ErrorText>{save.error}</ErrorText>
          <div><Button type="submit" variant="secondary" pending={save.pending} disabled={!hydrated || text.trim().length < 10}>Save new version</Button></div>
        </form>
      </Section>
      {selected ? (
        <Section title={`Version ${selected.version}`} description={selected.note ?? undefined}>
          <p><Badge tone={STATUS[selected.status][1]}>{STATUS[selected.status][0]}</Badge> {selected.active ? <Badge tone="pen">Live</Badge> : null}</p>
          <TestReport report={selected.evalReport} />
          {selected.active || selected.status === 'PASSED' ? (
            <Field label="Reason" hint="Say why you are changing what customers can choose. It is kept in the history below."><Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
          ) : null}
          <ErrorText>{act.error}</ErrorText>
          <div className="flex flex-wrap gap-2">
            {selected.status === 'PASSED' ? null : <Button variant="secondary" pending={act.pending} disabled={!hydrated} onClick={() => void test(selected)}>Check this version</Button>}
            {selected.active
              ? <Button variant="danger" disabled={!hydrated || act.pending || reason.trim().length < 3} onClick={() => void deactivate()}>Take it offline</Button>
              : <Button disabled={!hydrated || selected.status !== 'PASSED' || act.pending || reason.trim().length < 3} onClick={() => void activate(selected)}>{rollback ? `Go back to version ${selected.version}` : 'Make this version live'}</Button>}
          </div>
          {!selected.active && selected.status !== 'PASSED' ? <p className="text-sm">It can go live only after it passes its check.</p> : null}
          <h3 className="text-lg">{active && !selected.active ? `What is different from the live version ${active.version}` : 'Text'}</h3>
          {active && !selected.active ? <Diff before={active.body} after={selected.body} /> : <p className="border border-rule p-3 text-sm break-words whitespace-pre-wrap">{selected.body}</p>}
        </Section>
      ) : null}
      <Section title="Versions">
        <ul>
          {lens.versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-rule py-2">
              <span>Version {v.version} <Badge tone={STATUS[v.status][1]}>{STATUS[v.status][0]}</Badge> {v.active ? <Badge tone="pen">Live</Badge> : null}<span className="block text-sm text-ink-soft">{formatDateTime(v.createdAt)}{v.note ? ` · ${v.note}` : ''}</span></span>
              <Button variant="quiet" size="sm" aria-pressed={v.id === selected?.id} onClick={() => setSelected(v.id)}>View version {v.version}</Button>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="History">
        {lens.history.length === 0 ? <p className="text-ink-soft">Nothing recorded yet.</p> : (
          <ul>{lens.history.map((h, i) => <li key={i} className="border-b border-rule py-2 text-sm">{formatDateTime(h.at)} · {HISTORY[h.action] ?? h.action}{h.reason ? `: ${h.reason}` : ''}</li>)}</ul>
        )}
      </Section>
      <Section title="Delete">{active ? <p className="text-ink-soft">This guide is live, so it cannot be deleted. Take it offline first.</p> : <DeleteLens lens={lens} />}</Section>
    </>
  );
}

/** Asked a second time, because it cannot be undone. */
function DeleteLens({ lens }: { lens: LensDetail }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const toast = useToast();
  const action = useAction();
  const [sure, setSure] = useState(false);
  const { versions: { length: versions }, testQuestions } = lens;
  const remove = () => action.run(async () => { await api(`/api/lenses/${encodeURIComponent(lens.id)}`, 'DELETE'); toast({ title: `“${lens.title}” was deleted` }); router.push('/admin/lenses'); router.refresh(); });
  if (!sure) return <div><Button variant="danger" disabled={!hydrated} onClick={() => setSure(true)}>Delete this guide</Button></div>;
  return (
    <div role="group" aria-label="Delete this guide for good" className="flex flex-col gap-3">
      <p className="max-w-prose"><strong>Delete “{lens.title}” for good?</strong> {versions === 1 ? 'Its text goes' : `All ${versions} versions go`} with it, and this cannot be undone.{testQuestions ? ` ${plural(testQuestions, 'test question')} that ${testQuestions === 1 ? 'uses' : 'use'} it will stay, without a guide.` : ''}</p>
      <ErrorText>{action.error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" pending={action.pending} onClick={() => void remove()}>Yes, delete it</Button>
        <Button variant="secondary" autoFocus disabled={action.pending} onClick={() => setSure(false)}>Keep it</Button>
      </div>
    </div>
  );
}

export function NewLens() {
  const router = useRouter();
  const hydrated = useHydrated();
  const action = useAction();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const get = (k: string) => String(data.get(k));
    void action.run(async () => {
      const { id } = await api<LensDetail>('/api/lenses', 'POST', { title: get('title'), slug: get('slug'), description: get('description'), body: get('body') });
      router.push(`/admin/lenses/${id}`);
    });
  };
  return (
    <form method="post" onSubmit={submit} className="flex max-w-2xl flex-col gap-3">
      <Field label="Title" required><Input name="title" maxLength={80} /></Field>
      <Field label="Short name" hint="One to three words joined by dashes, such as cash-first. Use small letters. Customers do not see it, and it cannot be changed later." required><Input name="slug" maxLength={48} autoCapitalize="none" spellCheck={false} /></Field>
      <Field label="Description" hint="One line that customers see when they choose a guide." required><Input name="description" maxLength={200} /></Field>
      <Field label="Guide text" hint="Say what to look at first and why. For example: for a bank, look at bad loans first, then deposits." required><Textarea name="body" rows={6} maxLength={6000} /></Field>
      <ErrorText>{action.error}</ErrorText>
      <div><Button type="submit" pending={action.pending} disabled={!hydrated}>Create draft</Button></div>
    </form>
  );
}
