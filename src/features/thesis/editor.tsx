'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import { Button, LinkButton } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { LengthNote } from '@/components/ui/length-note';
import { Input, Textarea } from '@/components/ui/input';
import type { CompanyView, InstrumentRef, ThesisInput, ThesisView } from '@/contracts';
import { errorText, request, RequestError } from '@/features/copilot/http';
import { formatMetric } from '@/lib/format';
import { ClaimEditor } from './claim-editor';
import { claimFromMeasure, latestOf, newClaim, starterMeasures, toClaim, toDraft, toMeasures, type DraftClaim, type Measure } from './measures';

export interface ThesisEditorProps {
  /** Set when editing. The company cannot change then. */
  thesisId?: string;
  company: InstrumentRef | null;
  measures: Measure[];
  initial?: { title: string; summary: string; claims: ThesisInput['claims'] };
  /** Whether drafting will use AI. Without it the person's sentences are split by rules. */
  aiReady: boolean;
}
const MAX_CLAIMS = 8;
const MAX_SUMMARY = 1500;
const MAX_TITLE = 120;
const defaultTitle = (c: InstrumentRef | null) => (c ? `Why I own ${c.name}`.slice(0, 120) : '');
interface DraftResponse { draft: ThesisInput; method: 'AI' | 'RULES'; notes: string[] }

export function ThesisEditor(props: ThesisEditorProps) {
  const router = useRouter();
  const [company, setCompany] = useState(props.company);
  const [measures, setMeasures] = useState(props.measures);
  const [title, setTitle] = useState(props.initial?.title ?? '');
  const [summary, setSummary] = useState(props.initial?.summary ?? '');
  const [claims, setClaims] = useState<DraftClaim[]>(() => (props.initial?.claims ?? []).map((c, i) => ({ ...toDraft(c, props.measures, props.company?.currency ?? 'INR'), key: `saved-${i}` }))); // the same key on the server and in the browser
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<string[]>([]);
  const [problem, setProblem] = useState<{ code: string; message: string } | null>(null);
  const [busy, setBusy] = useState<'draft' | 'save' | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const reasons = useRef<HTMLHeadingElement>(null);
  const why = useRef<HTMLTextAreaElement>(null);
  /** Where the keyboard goes once the screen has changed: a reason by its key, the first mistake, the list, or the first question. */
  const next = useRef<string | 'mistake' | 'reasons' | 'why' | null>(null);
  useEffect(() => {
    const to = next.current;
    if (!to) return;
    const control = 'select, input:not([type=hidden]), textarea';
    const item = to === 'mistake' ? list.current?.querySelector<HTMLElement>('[data-mistake]') : list.current?.querySelector<HTMLElement>(`[data-reason="${CSS.escape(to)}"]`);
    // A chosen measure needs only its limit; anything else starts at its first control.
    const target = to === 'reasons' ? reasons.current : to === 'why' ? why.current : item?.querySelector<HTMLElement>('[aria-invalid=true]') ?? item?.querySelector<HTMLElement>('input[inputmode=decimal]:not([data-idle])') ?? item?.querySelector<HTMLElement>(control);
    if (!target) return;
    next.current = null;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center' });
  });
  const ready = useHydrated();
  const early = useEarlyInput();
  const currency = company?.currency ?? 'INR';
  const editing = props.thesisId !== undefined;
  const room = claims.length < MAX_CLAIMS;

  const add = (claim: DraftClaim) => { next.current = claim.key; setClaims((all) => [...all, claim]); };
  const choose = async (i: InstrumentRef) => {
    next.current = 'why';
    setCompany(i);
    setMeasures([]);
    // Written reasons still make sense for another company. Measured ones may not.
    setClaims((list) => list.filter((c) => c.kind === 'TEXT'));
    if (!i.coverage) return;
    try { setMeasures(toMeasures(await request<CompanyView>(`/api/companies/${encodeURIComponent(i.id)}`))); } catch (e) { setProblem({ code: 'LOAD', message: errorText(e) }); }
  };
  const tell = (code: string, message: string) => { setProblem({ code, message }); top.current?.focus(); };
  const fail = (e: unknown) => tell(e instanceof RequestError ? e.code : 'INTERNAL', errorText(e));

  const draft = async () => {
    if (!company) return;
    setBusy('draft');
    setProblem(null);
    try {
      const result = await request<DraftResponse>('/api/theses/draft', { body: { instrumentId: company.id, text: summary.trim() } });
      const added = result.draft.claims.map((c) => toDraft(c, measures, currency));
      next.current = 'reasons';
      setClaims((list) => [...list.filter((c) => c.text.trim() || c.metricKey), ...added].slice(0, MAX_CLAIMS));
      if (!title) setTitle(result.method === 'AI' ? result.draft.title : defaultTitle(company));
      setNotes(result.notes);
    } catch (e) { fail(e); } finally { setBusy(null); }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    if (!company) return tell('FORM', 'Choose a company first.');
    if (summary.trim().length > MAX_SUMMARY) { next.current = 'why'; return setProblem({ code: 'FORM', message: 'What you wrote is too long to save. Shorten it first.' }); }
    if (title.trim().length > MAX_TITLE) return tell('FORM', `The name is too long. Shorten it to ${MAX_TITLE} characters.`);
    const checked = claims.map((c) => ({ key: c.key, ...toClaim(c, measures, currency) }));
    const wrong = Object.fromEntries(checked.flatMap((c) => ('error' in c ? [[c.key, c.error]] : [])));
    setErrors(wrong);
    if (claims.length === 0) { next.current = 'reasons'; return setProblem({ code: 'FORM', message: 'Add at least one reason.' }); }
    if (Object.keys(wrong).length > 0) { next.current = 'mistake'; return setProblem({ code: 'FORM', message: 'Some reasons need a small fix. See the notes beside them.' }); }
    const body = { title: title.trim() || defaultTitle(company), summary: summary.trim(), claims: checked.flatMap((c) => ('claim' in c ? [c.claim] : [])) };
    setBusy('save');
    try {
      const saved = await request<ThesisView>(editing ? `/api/theses/${encodeURIComponent(props.thesisId!)}` : '/api/theses', { method: editing ? 'PATCH' : 'POST', body: editing ? body : { ...body, instrumentId: company.id } });
      router.push(`/theses/${saved.id}`);
    } catch (e) { fail(e); setBusy(null); }
  };

  const wordsOnly = company !== null && !company.coverage && claims.length > 0 && claims.every((c) => c.kind === 'TEXT');
  const starters = starterMeasures(measures).filter((m) => !claims.some((c) => c.metricKey === m.key));
  return (
    <form ref={early} onSubmit={save} noValidate className="space-y-8 *:max-w-3xl">
      <div ref={top} tabIndex={-1} className="outline-none">
        {problem ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 border-l-2 border-down pl-3">
            <p className="min-w-0 flex-1 basis-64">{problem.message}</p>
            {problem.code === 'PLAN_LIMIT' ? <><LinkButton href="/theses" variant="secondary" size="sm">Archive one</LinkButton><LinkButton href="/billing" variant="secondary" size="sm">See plans</LinkButton></> : null}
          </div>
        ) : null}
      </div>

      {editing ? null : company
        ? <p className="flex flex-wrap items-center gap-x-3 border-y border-rule py-2"><strong>{company.name}</strong><span className="text-ink-soft">{company.exchange} {company.symbol}</span><Button variant="quiet" size="sm" className="ml-auto" onClick={() => setCompany(null)}>Change</Button></p>
        : <CompanySearch hideLabel={false} label="Company" placeholder="Company name or symbol" onSelect={(i) => void choose(i)} />}

      <div className="space-y-3">
        <Field label={`Why do you own ${company?.name ?? 'it'}, or follow it?`} hint="Write it the way you would tell a friend. This is what you will read again when something changes.">
          <Textarea ref={why} rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="For example: It earns a high return on its money, has almost no debt, and keeps raising prices without losing customers." />
        </Field>
        <LengthNote length={summary.trim().length} max={MAX_SUMMARY} then="to save it" />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button variant="secondary" pending={busy === 'draft'} disabled={!company || summary.trim().length < 10 || summary.trim().length > MAX_SUMMARY || !room || busy !== null} onClick={() => void draft()}>{props.aiReady ? 'Draft reasons from this with AI' : 'Split this into reasons'}</Button>
          <p className="text-sm text-ink-soft">{props.aiReady ? 'You check and edit everything before it is saved.' : 'No AI is used. Each sentence becomes one reason you can edit.'}</p>
        </div>
        <div aria-live="polite">{notes.length > 0 ? <ul className="border-l-2 border-rule-strong pl-3 text-sm text-ink-soft">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}</div>
      </div>

      <section aria-labelledby="reasons" className="max-w-none!">
        <h2 id="reasons" ref={reasons} tabIndex={-1} className="text-2xl outline-none">Your reasons</h2>
        <p className="mt-1 text-ink-soft">Each one is checked when a new filing or result arrives. A number with a limit is the clearest check.</p>
        {claims.length > 0 ? (
          <ol ref={list} className="mt-3 divide-y divide-rule border-y border-rule">
            {claims.map((c, i) => <ClaimEditor key={c.key} n={i + 1} claim={c} measures={measures} currency={currency} error={errors[c.key]} onChange={(next) => { setClaims((list) => list.map((x) => (x.key === c.key ? next : x))); setErrors((e) => { const rest = { ...e }; delete rest[c.key]; return rest; }); }} onRemove={() => { next.current = 'reasons'; setClaims((list) => list.filter((x) => x.key !== c.key)); }} />)}
          </ol>
        ) : null}
        {room ? (
          <div className="mt-4 space-y-3">
            {starters.length > 0 ? (
              <div>
                <p className="text-sm text-ink-soft">Start from a figure we hold. You set the limit.</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {starters.map((m) => <li key={m.key}><Button variant="secondary" size="sm" onClick={() => add(claimFromMeasure(m))}>{m.label}: now {formatMetric(latestOf(m, 'ANNUAL')!, m.unit)}</Button></li>)}
                </ul>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {measures.length > 0 ? <Button variant="quiet" onClick={() => add(newClaim({ kind: 'METRIC' }))}>Add another measure</Button> : null}
              <Button variant="quiet" onClick={() => add(newClaim())}>Add a reason in words</Button>
            </div>
          </div>
        ) : <p className="mt-3 text-sm text-ink-soft">A thesis can hold {MAX_CLAIMS} reasons. Fewer is easier to follow.</p>}
      </section>

      <Field label="Name for this thesis" optional={!editing}><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={defaultTitle(company) || 'Why I own it'} /></Field>
      <LengthNote length={title.trim().length} max={MAX_TITLE} then="to save it" />
      {wordsOnly ? <p className="border-l-2 border-warn pl-3">We hold no figures for {company.name} yet, so we cannot check these reasons now. You can still save them. They do not use one of the theses in your plan until there is something to check, and we will tell you when that happens.</p> : null}
      <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-4">
        <Button type="submit" size="lg" pending={busy === 'save'} disabled={busy !== null || !ready}>{editing ? 'Save changes' : wordsOnly ? 'Save my reasons' : 'Save and check now'}</Button>
        <LinkButton href={editing ? `/theses/${props.thesisId}` : '/theses'} variant="quiet">Cancel</LinkButton>
      </div>
    </form>
  );
}
