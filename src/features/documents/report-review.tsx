'use client';
import { CheckCircle2, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { Button, LinkButton } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Select } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { UNIT_FACTORS, type FigurePart, type InstrumentRef, type Place, type ReportBasisView, type ReportCheck, type ReportEdits, type ReportFiguresView, type UnitName } from '@/contracts';
import { errorText, request } from '@/features/copilot/http';
import { backToQuestion } from './add-report';
import { FigureRow, type Change } from './figure-row';
import { PageView, type Shown } from './page-view';

const BASIS = { CONSOLIDATED: 'Group accounts (consolidated)', STANDALONE: 'Company alone (standalone)' } as const;
const KIND = { balance: 'Balance sheet', income: 'Profit and loss', cash: 'Cash flow' } as const;
const UNITS: { value: UnitName; label: string }[] = [{ value: 'crore', label: '₹ crore' }, { value: 'lakh', label: '₹ lakh' }, { value: 'million', label: '₹ million' }, { value: 'thousand', label: '₹ thousand' }, { value: 'billion', label: '₹ billion' }, { value: 'rupees', label: 'Rupees' }];
const ENTITY = [{ value: 'GENERAL', label: 'A company' }, { value: 'BANK', label: 'A bank' }, { value: 'NBFC', label: 'A finance company (NBFC)' }];
const placesOf = (p: FigurePart) => [...p.places, ...p.cells.flatMap((c) => c.places)];
const failedOf = (v: ReportFiguresView) => v.accounts.flatMap((a) => a.checks).filter((c) => c.status === 'FAILED');

export function ReportReview({ initial, from }: { initial: ReportFiguresView; /** The conversation to go back to once the figures are in use. */ from: string | null }) {
  const [view, setView] = useState(initial);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const url = `/api/documents/${encodeURIComponent(view.filingId)}/figures`;
  const run = useCallback(async (work: () => Promise<ReportFiguresView>, failedTitle: string): Promise<boolean> => {
    setBusy(true);
    try { setView(await work()); return true; } catch (e) { toast({ title: failedTitle, description: errorText(e), tone: 'error' }); return false; } finally { setBusy(false); }
  }, [toast]);
  const start = (instrumentId?: string) => {
    setView((v) => ({ ...v, status: 'READING', error: null }));
    void run(() => request<ReportFiguresView>(url, { body: { ...(instrumentId ? { instrumentId } : {}) } }), 'Not started').then((ok) => { if (!ok) void request<ReportFiguresView>(url).then(setView).catch(() => undefined); });
  };
  // Another tab, or a request whose reply was lost, may be doing the reading.
  useEffect(() => {
    if (view.status !== 'READING' || busy) return;
    const timer = setTimeout(() => { void request<ReportFiguresView>(url).then(setView).catch(() => setView((v) => ({ ...v }))); }, 2500);
    return () => clearTimeout(timer);
  }, [view, busy, url]);

  if (view.status === 'NONE' || view.status === 'FAILED') return <Start view={view} onStart={start} />;
  if (view.status === 'READING') return <p role="status" className="border-y border-rule py-6">Looking for the balance sheet, profit and loss and cash flow. This usually takes a few seconds. You can leave this page and come back.</p>;
  return <Review view={view} busy={busy} url={url} run={run} from={from} />;
}

function Start({ view, onStart }: { view: ReportFiguresView; onStart: (instrumentId?: string) => void }) {
  const [company, setCompany] = useState<InstrumentRef | null>(null);
  if (view.company?.covered) return <p className="max-w-prose border-y border-rule py-4">We already have the accounts of {view.company.name} from its own filings, so charts use those. You can still ask about this document.</p>;
  const ready = view.company !== null || company !== null;
  return (
    <div className="max-w-prose space-y-4">
      {view.error ? <p role="alert" className="border-l-4 border-warn bg-warn-wash p-3">{view.error}</p> : null}
      <p>We look for the balance sheet, profit and loss and cash flow in this report and copy the printed figures. You then compare them with the page. Nothing is used in a chart, a ratio or an answer before you confirm, and only you ever see the figures.</p>
      {view.company ? <p>Company: <strong>{view.company.name}</strong></p> : company ? <p>Company: <strong>{company.name}</strong> <Button variant="quiet" size="sm" onClick={() => setCompany(null)}>Change</Button></p> : <CompanySearch hideLabel={false} label="Company it belongs to" placeholder="Company name or symbol" onSelect={setCompany} />}
      <Button disabled={!ready} onClick={() => onStart(company?.id)}>{view.status === 'FAILED' ? 'Try again' : 'Read the figures'}</Button>
    </div>
  );
}

type Run = (work: () => Promise<ReportFiguresView>, failedTitle: string) => Promise<boolean>;
function Review({ view, busy, url, run, from }: { view: ReportFiguresView; busy: boolean; url: string; run: Run; from: string | null }) {
  const pages = useMemo(() => [...new Set(view.tables.flatMap((t) => t.pages))].sort((a, b) => a - b), [view.tables]);
  const [picked, setPicked] = useState<{ key: string; shown: Shown }>(() => ({ key: '', shown: { page: pages[0] ?? 1, places: [], label: 'nothing yet' } }));
  const rowPlaces = useMemo(() => new Map<string, { places: Place[]; label: string }>([...view.spare.map((s) => [s.rowId, { places: s.places, label: s.label }] as const), ...view.accounts.flatMap((a) => a.lines.flatMap((l) => l.parts.map((p) => [p.rowId, { places: placesOf(p), label: p.label }] as const)))]), [view]);
  const show = (key: string, places: Place[], label: string, names: Shown['names'] = []) => { if (places.length) setPicked({ key, shown: { page: places[0].page, places, label, names } }); };
  const change: Change = (edit) => run(() => request<ReportFiguresView>(url, { method: 'PUT', body: { revision: view.revision, edits: edit(view.edits) } }), 'Not saved');
  const failed = failedOf(view), inUse = view.inUse !== null, current = view.inUse === view.revision;
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-6">
      <div className="sticky top-14 z-10 -mx-4 bg-paper px-4 pb-2 sm:-mx-6 sm:px-6 lg:top-20 lg:mx-0 lg:self-start lg:px-0 short:static">
        <PageView filingId={view.filingId} shown={picked.shown} pages={pages} printed={view.printed} onPage={(page) => setPicked({ key: '', shown: { page, places: [], label: 'nothing' } })} />
      </div>
      <div className="min-w-0 pb-24">
        <p className="mt-3 text-ink-soft lg:mt-0">Pick a line to see it marked on the page. Correct what is wrong, leave out what you do not trust, then confirm.</p>
        {view.notes.length ? <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">{view.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
        <Reading view={view} change={change} busy={busy} />
        {view.accounts.map((a) => (
          <section key={a.basis} aria-labelledby={`h-${a.basis}`} className="mt-8">
            <h2 id={`h-${a.basis}`} className="text-xl">{BASIS[a.basis]}</h2>
            {!a.basisStated ? <p className="mt-1 text-sm text-warn">The pages do not say whether these are the accounts of the group or of the company alone. We treat them as the company alone. Check the heading on the page.</p> : null}
            <Checks checks={a.checks} onShow={(c) => { const rows = c.rowIds.flatMap((id) => rowPlaces.get(id) ?? []); const on = rows[0]?.places[0]?.page; show(c.label, rows.flatMap((r) => r.places).filter((p) => p.page === on), rows.map((r) => r.label).join(', ')); }} canShow={(c) => c.rowIds.some((id) => rowPlaces.get(id)?.places.length)} />
            <ul className="mt-3 divide-y divide-rule border-y border-rule">
              {a.lines.map((l) => { const key = `${a.basis}:${l.item}`; return <FigureRow key={key} line={l} accounts={a} spare={view.spare.filter((s) => s.basis === a.basis)} selected={picked.key === key} busy={busy} change={change} onShow={() => show(key, l.parts.flatMap(placesOf), `${l.label}, ${l.parts.map((p) => p.cells.map((c) => c.text).join(' and ')).join('; ')}`, l.parts.flatMap((p) => p.places.map((place) => ({ text: p.label, place }))))} />; })}
            </ul>
            <Missing key={view.revision} accounts={a} view={view} change={change} busy={busy} />
          </section>
        ))}
        {view.accounts.length > 1 ? <p className="mt-6 text-sm text-ink-soft">Boards and answers use the group accounts when a report has both.</p> : null}
      </div>
      <div className="fixed inset-x-0 bottom-16 z-20 border-t border-rule-strong bg-surface px-4 py-3 lg:sticky lg:bottom-0 lg:col-start-2 lg:px-0 short:static">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm">{current ? 'In use for you only.' : inUse ? 'Your latest changes are not in use yet.' : failed.length ? `${failed.length} ${failed.length === 1 ? 'check' : 'checks'} failed.` : 'All checks passed. Not in use yet.'}</p>
          <div className="flex flex-wrap gap-2">
            {inUse ? <Button variant="quiet" size="sm" disabled={busy} onClick={() => run(() => request<ReportFiguresView>(url, { method: 'DELETE' }), 'Not changed')}>Stop using</Button> : null}
            {current && from ? <LinkButton size="sm" href={backToQuestion(from)}>Back to your question</LinkButton> : current && view.company ? <LinkButton size="sm" href={`/ask?company=${encodeURIComponent(view.company.id)}`}>Ask about {view.company.name}</LinkButton> : <Confirm view={view} failed={failed} busy={busy} onConfirm={() => run(() => request<ReportFiguresView>(`${url}/confirm`, { body: { revision: view.revision, failedChecks: failed.length } }), 'Not confirmed')} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Confirm({ view, failed, busy, onConfirm }: { view: ReportFiguresView; failed: ReportCheck[]; busy: boolean; onConfirm: () => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const nothing = view.accounts.every((a) => a.lines.every((l) => l.leftOut || l.values.every((v) => v === null)));
  if (!failed.length) return <Button size="sm" pending={busy} disabled={nothing} onClick={onConfirm}>Confirm all and use</Button>;
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Some checks failed" description="A figure may be misread, or the company may have changed how it counts. Charts and ratios built on a wrong figure are wrong too."
      trigger={<Button size="sm" disabled={busy || nothing}>Confirm all and use</Button>}
      footer={<><DialogClose render={<Button variant="secondary" />}>Look again</DialogClose><Button pending={busy} onClick={async () => { if (await onConfirm()) setOpen(false); }}>I have checked, use them</Button></>}
    ><ul className="list-disc space-y-1 pl-5">{failed.map((c, i) => <li key={i}>{c.label}</li>)}</ul></Dialog>
  );
}

function Checks({ checks, onShow, canShow }: { checks: ReportCheck[]; onShow: (c: ReportCheck) => void; canShow: (c: ReportCheck) => boolean }) {
  const failed = checks.filter((c) => c.status === 'FAILED'), passed = checks.filter((c) => c.status === 'PASSED');
  return (
    <div className="mt-2">
      {failed.length ? (
        <ul className="space-y-2">
          {failed.map((c, i) => (
            <li key={i} className="flex gap-2 rounded-md border border-warn bg-warn-wash p-2 text-sm">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" />
              <div className="min-w-0"><p className="font-semibold break-words"><span className="sr-only">Failed: </span>{c.label}</p>{c.detail ? <p>{c.detail}</p> : null}{canShow(c) ? <Button variant="quiet" size="sm" className="-ml-3" onClick={() => onShow(c)}>Show on the page<span className="sr-only">: {c.label}</span></Button> : null}</div>
            </li>
          ))}
        </ul>
      ) : null}
      {passed.length ? (
        <details className="mt-1 text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 sm:min-h-8"><CheckCircle2 aria-hidden className="size-4 text-up" />{passed.length} {passed.length === 1 ? 'check' : 'checks'} passed</summary>
          <ul className="list-disc space-y-1 pl-9 text-ink-soft">{passed.map((c, i) => <li key={i}>{c.label}</li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}

/** What kind of report it is, and the unit of each page. A wrong unit makes every figure wrong by a hundred times. */
function Reading({ view, change, busy }: { view: ReportFiguresView; change: Change; busy: boolean }) {
  const open = view.tables.some((t) => !t.unit);
  return (
    <details open={open} className="mt-3 rounded-md border border-rule bg-surface px-3">
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 py-2 font-semibold">Pages and units <span className="font-normal text-ink-soft">{[...new Set(view.tables.map((t) => (t.unitName ? UNITS.find((u) => u.value === t.unitName)!.label : 'unit missing')))].join(', ')}</span></summary>
      <div className="grid gap-3 pb-3 sm:grid-cols-2">
        <Field label="This is the report of"><Select disabled={busy} value={view.entityType} options={ENTITY} onChange={(e) => change((x) => ({ ...x, entityType: e.target.value as NonNullable<ReportEdits['entityType']>, rows: [], leftOut: [] }))} /></Field>
        {view.tables.map((t) => (
          <Field key={t.id} label={`${KIND[t.kind]}, ${t.basis === 'CONSOLIDATED' ? 'group' : 'company alone'}`} hint={`Page ${t.pages.join(' and ')}. ${t.unit ? `The page says “${t.unit.text}”.` : 'The page names no unit.'}`} error={t.unit ? null : 'Choose the unit.'}>
            <Select disabled={busy} value={t.unitName ?? ''} placeholder={t.unit ? undefined : 'Choose'} options={UNITS.filter((u) => u.value in UNIT_FACTORS)} onChange={(e) => { const unit = e.target.value as UnitName; if (unit) void change((x) => ({ ...x, units: { ...x.units, [t.id]: unit } })); }} />
          </Field>
        ))}
      </div>
    </details>
  );
}

/** Lines we looked for in vain, with a way to point at the row. */
function Missing({ accounts, view, change, busy }: { accounts: ReportBasisView; view: ReportFiguresView; change: Change; busy: boolean }) {
  const [item, setItem] = useState(''), [rowId, setRowId] = useState('');
  const spare = view.spare.filter((s) => s.basis === accounts.basis);
  if (!accounts.missing.length) return null;
  const add = () => change((e) => ({ ...e, rows: [...e.rows, { basis: accounts.basis, item: item as ReportEdits['rows'][number]['item'], rowId }] }));
  return (
    <details className="mt-3 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center sm:min-h-8">Not found: {accounts.missing.map((m) => m.label.toLowerCase()).join(', ')}</summary>
      <p className="mt-1 max-w-prose text-ink-soft">Many companies do not have or print these. Measures that need them are shown as not available. If you see one on the page, choose its row.</p>
      {spare.length ? (
        <div className="mt-2 grid items-end gap-3 sm:grid-cols-[1fr_1.6fr_auto]">
          <Field label="Line"><Select value={item} onChange={(e) => setItem(e.target.value)} placeholder="Choose" options={accounts.missing.map((m) => ({ value: m.item, label: m.label }))} /></Field>
          <Field label="Row on the page"><Select value={rowId} onChange={(e) => setRowId(e.target.value)} placeholder="Choose" options={spare.map((s) => ({ value: s.rowId, label: `${s.label.slice(0, 70)}: ${s.texts.map((t) => t ?? 'none').join(' | ')}` }))} /></Field>
          <Button variant="secondary" disabled={!item || !rowId} pending={busy} onClick={add}>Use</Button>
        </div>
      ) : null}
    </details>
  );
}
