'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { textLink } from '@/components/ui/styles';
import { addReportHref } from '@/features/documents/add-report';
import type { InstrumentRef } from '@/contracts';
import { useHydrated } from '@/components/shell/use-hydrated';
import { api, ApiFailure, useAction } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import type { SampleQuestionView } from '@/server/samples';
import type { TestQuestionView } from '@/server/test-questions';
import { Figures } from '../samples/figures';
import { text, useAdmin } from '../use-admin';

const BASE = '/api/admin/test-questions';

export function NewTestQuestion({ guides, sample, guideId }: { guides: readonly { id: string; title: string }[]; /** Fills in the form. Give the form a new key with it. */ sample?: SampleQuestionView; guideId?: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const action = useAction();
  const [company, setCompany] = useState<InstrumentRef | null>(sample?.company ?? null);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void action.run(async () => {
      if (!company) throw new Error('Choose a company from the list.');
      const lensId = text(data, 'lensId');
      const { id } = await api<{ id: string }>(BASE, 'POST', { question: text(data, 'question'), mustCover: text(data, 'mustCover'), instrumentId: company.id, ...(lensId ? { lensId } : {}), ...(sample ? { sample: sample.key } : {}) });
      router.push(`/admin/test-questions/${id}`);
    });
  };
  return (
    <form method="post" onSubmit={submit} className="flex max-w-2xl flex-col gap-4">
      {sample ? <p role="status" className="border-l-2 border-pen pl-3">Filled in from the sample. Nothing is saved yet.</p> : null}
      <Field label="Question" hint="Write it the way a customer would." required><Textarea name="question" rows={2} minLength={3} maxLength={2000} defaultValue={sample?.question} autoFocus={sample !== undefined} /></Field>
      <CompanySearch label="Company" hideLabel={false} placeholder="Type a name or symbol" defaultValue={company} onSelect={setCompany} onClear={() => setCompany(null)} />
      {company && !company.coverage ? <p role="status" className="border-l-2 border-warn pl-3"><strong>We have no figures for {company.name} yet.</strong> The answer can only say that. To ask about it, <Link href={addReportHref(company.id, null)} className={textLink}>add its annual report</Link>. Only you can then ask about it, on the Ask page and not here.</p> : null}
      <Field label="A good answer must cover" hint="In plain words. For example: how bad loans changed over three years, and why." required><Textarea name="mustCover" rows={sample ? 6 : 3} minLength={3} maxLength={2000} defaultValue={sample?.mustCover} /></Field>
      {sample && sample.company.id === company?.id ? <Figures figures={sample.figures} /> : null}
      {guides.length ? <Field label="Guide" hint="The newest version is used, even if it is not live yet." optional><Select name="lensId" defaultValue={guideId} placeholder="No guide" options={guides.map((g) => ({ value: g.id, label: g.title }))} /></Field> : null}
      <ErrorText>{action.error}</ErrorText>
      <div><Button type="submit" pending={action.pending} disabled={!hydrated}>Save question</Button></div>
    </form>
  );
}

export function RunTestQuestion({ id, again }: { id: string; again: boolean }) {
  const admin = useAdmin();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant={again ? 'secondary' : 'primary'} pending={admin.pending} disabled={admin.disabled} onClick={() => void admin.run(() => api(`${BASE}/${id}/run`, 'POST'), 'Answer ready')}>{again ? 'Run again' : 'Run this question'}</Button>
        <p role="status" className="text-sm text-ink-soft">{admin.pending ? 'Writing the answer. This can take a minute.' : again ? 'A new answer replaces the one below. To compare the two, open this page in a second tab first.' : ''}</p>
      </div>
      <ErrorText>{admin.error}</ErrorText>
    </div>
  );
}

export function JudgeForm({ q }: { q: TestQuestionView }) {
  const admin = useAdmin();
  const [note, setNote] = useState(q.note ?? '');
  const [asked, setAsked] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null), lacks = note.trim().length < 3;
  const judge = (verdict: 'GOOD' | 'NEEDS_WORK') => admin.run(() => api(`${BASE}/${q.id}`, 'PATCH', { answeredAt: q.answeredAt, verdict, ...(note.trim() ? { note } : {}) }), 'Verdict saved');
  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <Field label="Note" hint="Needed for “Needs work”. Say what is missing or wrong, so it can be fixed." error={asked && lacks ? 'Write in a few words what is missing or wrong. Then press “Needs work” again.' : null}><Textarea ref={box} value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} /></Field>
      <ErrorText>{admin.error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" aria-pressed={q.verdict === 'GOOD'} disabled={admin.disabled || admin.pending} onClick={() => void judge('GOOD')}>Good</Button>
        <Button variant="secondary" aria-pressed={q.verdict === 'NEEDS_WORK'} disabled={admin.disabled || admin.pending} onClick={() => { if (lacks) { setAsked(true); box.current?.focus(); } else void judge('NEEDS_WORK'); }}>Needs work</Button>
      </div>
    </div>
  );
}

export function DeleteTestQuestion({ id }: { id: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const action = useAction();
  const [sure, setSure] = useState(false);
  const remove = () => action.run(async () => { await api(`${BASE}/${id}`, 'DELETE'); router.push('/admin/test-questions'); });
  return (
    <div>
      <ErrorText>{action.error}</ErrorText>
      <Button variant="danger" pending={action.pending} disabled={!hydrated} onClick={() => (sure ? void remove() : setSure(true))}>{sure ? 'Confirm delete' : 'Delete this question'}</Button>
    </div>
  );
}

/** One request per question, one after another. Each checks the daily AI limit itself, and none can run out of time because of the others. */
export function RunAll({ questions }: { questions: readonly { id: string; question: string }[] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [done, setDone] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ question: string; why: string }[]>([]);
  const stopped = useRef(false);
  useEffect(() => { stopped.current = false; return () => { stopped.current = true; }; }, []);
  const total = questions.length;

  const runAll = async () => {
    stopped.current = false;
    setFailed([]);
    for (const [i, q] of questions.entries()) {
      if (stopped.current) break;
      setDone(i);
      try { await api(`${BASE}/${q.id}/run`, 'POST'); } catch (e) {
        const why = e instanceof Error ? e.message : 'That did not work.';
        setFailed((f) => [...f, { question: q.question, why }]);
        // Over the limit or signed out: the rest would fail the same way.
        if (e instanceof ApiFailure && ['UNAVAILABLE', 'RATE_LIMITED', 'UNAUTHENTICATED', 'FORBIDDEN'].includes(e.code)) break;
      }
    }
    setDone(null);
    router.refresh();
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" pending={done !== null} disabled={!hydrated} onClick={() => void runAll()}>Run all</Button>
        {done === null ? null : <Button variant="quiet" onClick={() => { stopped.current = true; }}>Stop after this one</Button>}
        <p role="status" className="text-sm text-ink-soft">{done === null ? 'Every new answer needs judging again. The verdict before it stays in view.' : `Running ${done + 1} of ${total}. Keep this page open.`}</p>
      </div>
      {failed.length ? <div role="alert"><p className="font-semibold text-down">Could not run {failed.length} of {total}. Their earlier answers were kept.</p><ul className="text-sm">{failed.map((f, i) => <li key={i}>{f.question}: {f.why}</li>)}</ul></div> : null}
    </div>
  );
}
