'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { LengthNote } from '@/components/ui/length-note';
import { Select } from '@/components/ui/select';
import { iconButton } from '@/components/ui/styles';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import { METRICS, METRIC_BY_KEY, type ParsedScreen, type ScreenQuery } from '@/contracts';
import { plural } from '@/lib/plural';
import { cn } from '@/lib/utils';
import { unwrap, useAction } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { conditionFiguresAction, parseScreenAction } from './actions';
import { inWords } from './in-words';
import { countKept, type ConditionFigures, type Kept, type Look } from './look';
import { hrefForQuery } from './url';
import { AMOUNT_UNIT, amountInWords, currencyOf, GROUP_LABEL, isAmount, OPERATOR_LABEL, readRows, RESULTS_ID, rowValue, toRows, unitHint, withCurrency, withMarket, type Row } from './units';

const keeps = (k: Kept) => `Keeps ${k.kept} of ${plural(k.of, 'company', 'companies')}${k.missing ? `; ${k.missing} ${k.missing === 1 ? 'has' : 'have'} no figure` : ''}${k.otherCurrency ? `; ${k.otherCurrency} ${k.otherCurrency === 1 ? 'reports' : 'report'} in another currency, so ${k.otherCurrency === 1 ? 'it is' : 'they are'} left out` : ''}.`;

function FilterRow({ row, kept, onChange, onRemove }: { row: Row; /** What this condition does alone. Null while there is no number, or no figures yet. */ kept: Kept | null; onChange: (next: Row) => void; onRemove: () => void }) {
  const metric = METRIC_BY_KEY.get(row.metricKey)!;
  const hint = unitHint(row);
  const words = amountInWords(row);
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-rule py-1.5">
      <Select aria-label="Measure" value={row.metricKey} onChange={(e) => onChange({ ...row, metricKey: e.target.value, value: '' })} className="min-w-0 max-sm:basis-full sm:w-60">
        {Object.entries(GROUP_LABEL).map(([group, label]) => (
          <optgroup key={group} label={label}>{METRICS.filter((m) => m.group === group).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</optgroup>
        ))}
      </Select>
      <Select aria-label={`${metric.label}: comparison`} value={row.operator} onChange={(e) => onChange({ ...row, operator: e.target.value as Row['operator'] })} className="w-28"
        options={Object.entries(OPERATOR_LABEL).map(([value, label]) => ({ value, label }))} />
      <Input aria-label={`${metric.label}: value in ${hint}`} data-enter-sends inputMode="decimal" value={row.value} onChange={(e) => onChange({ ...row, value: e.target.value })} className="tabular w-24" />
      {isAmount(row.metricKey) ? (
        <Select aria-label={`${metric.label}: currency`} value={row.currency ?? ''} onChange={(e) => onChange(withCurrency(row, e.target.value === 'USD' ? 'USD' : 'INR'))} placeholder="₹ or $?" className="w-32"
          options={(['INR', 'USD'] as const).map((c) => ({ value: c, label: AMOUNT_UNIT[c].hint }))} />
      ) : <span className="text-sm text-ink-soft">{hint}</span>}
      <p className="min-w-0 text-[13px] leading-snug text-ink-faint max-lg:order-last max-lg:basis-full lg:flex-1 lg:pl-2">
        {kept ? <span className="tabular font-semibold text-ink-soft">{keeps(kept)} </span> : null}{words ? <span className="tabular">Your amount: {words}. </span> : null}<span>{metric.plain}.</span>
      </p>
      <button type="button" className={`${iconButton} ml-auto`} aria-label={`Remove the ${metric.label} filter`} onClick={onRemove}><X aria-hidden className="size-4" /></button>
    </li>
  );
}

export function ScreenBuilder({ query, look, figures, sectors, summary }: { query: ScreenQuery; look: Look; /** For the measures in the address. Others are fetched when they are picked. */ figures: ConditionFigures; sectors: { sector: string; count: number }[]; /** The result in words, read out when it changes. */ summary: string | null }) {
  const formId = useId();
  const [picking, setPicking] = useState(false);
  const router = useRouter();
  const hydrated = useHydrated();
  const early = useEarlyInput<HTMLDivElement>();
  const [navigating, startNavigation] = useTransition();
  const parse = useAction();
  const [text, setText] = useState('');
  // Tied to the filters it led to, so it goes away when Back or a saved screen shows others.
  const [reading, setReading] = useState<{ parsed: ParsedScreen; href: string } | null>(null);
  /** Buttons are switched off while they work, which drops the keyboard. It goes to what they brought. */
  const focusOn = useRef<'results' | 'reading' | null>(null);
  const explained = useRef<HTMLDivElement>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [draft, setDraft] = useState({ from: query, country: query.country, sectors: query.sectors, rows: toRows(query) });
  // The address changed (paging, sorting, a saved screen): show what it now says.
  if (draft.from !== query && hrefForQuery(draft.from) !== hrefForQuery(query)) setDraft({ from: query, country: query.country, sectors: query.sectors, rows: toRows(query) });

  const parsed = reading && (navigating || reading.href === hrefForQuery(query)) ? reading.parsed : null;
  useEffect(() => {
    if (navigating || parse.pending || !focusOn.current) return;
    (focusOn.current === 'results' ? document.getElementById(RESULTS_ID) : explained.current)?.focus();
    focusOn.current = null;
  }, [navigating, parse.pending]);
  /** On a phone the form folds into one line once there are results. It is open for one address only, so Back and a saved screen show their list. */
  const [openAt, setOpenAt] = useState<string | null>(null);
  const here = hrefForQuery(query);
  const opened = summary === null || (openAt !== null && (navigating || openAt === here));
  const go = (next: ScreenQuery) => startNavigation(() => router.push(hrefForQuery(next, look), { scroll: false }));

  const describe = (e: FormEvent) => {
    e.preventDefault();
    void parse.run(async () => {
      const result = await unwrap(parseScreenAction(text, draft.country));
      setFormError(null);
      setNote(null);
      // Sectors are chosen from the list, never in words, so the ones already picked stay.
      const q = { ...result.query, sectors: draft.sectors };
      const moves = q.filters.length > 0 || q.sort !== undefined || q.country !== draft.country || q.currency !== undefined;
      setReading({ parsed: result, href: hrefForQuery(moves ? q : query) });
      // What was understood is there to be checked and changed, so the form stays open.
      setOpenAt(hrefForQuery(moves ? q : query));
      focusOn.current = 'reading';
      if (moves) {
        setDraft({ from: query, country: q.country, sectors: q.sectors, rows: toRows(q) });
        go(q);
      }
    });
  };

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const read = readRows(draft.rows, draft.country);
    setNote('note' in read ? read.note : null);
    if ('error' in read) return setFormError(read.error);
    setFormError(null);
    setOpenAt(null);
    focusOn.current = 'results';
    go({ ...query, country: draft.country, currency: read.currency ?? (query.sort && draft.country === 'ALL' ? query.currency : undefined), sectors: draft.sectors, filters: read.filters, page: 1 });
  };

  const [fetched, setFetched] = useState<ConditionFigures>({ companies: [], values: {}, currencies: {} });
  const asked = useRef(new Set<string>());
  const held = useMemo<ConditionFigures>(() => ({ companies: figures.companies.length ? figures.companies : fetched.companies, values: { ...fetched.values, ...figures.values }, currencies: { ...fetched.currencies, ...figures.currencies } }), [figures, fetched]);
  useEffect(() => {
    for (const { metricKey } of draft.rows) {
      if (held.values[metricKey] || asked.current.has(metricKey)) continue;
      asked.current.add(metricKey);
      // Counts are a help, not a step: without them the form works as before.
      void unwrap(conditionFiguresAction(metricKey)).then((more) => setFetched((f) => ({ companies: more.companies, values: { ...f.values, ...more.values }, currencies: { ...f.currencies, ...more.currencies } })), () => {});
    }
  }, [draft.rows, held]);
  const typed = draft.rows.filter((r) => rowValue(r) !== null);
  const counted = readRows(typed, draft.country);
  const scope = 'error' in counted ? null : { country: draft.country, currency: counted.currency, sectors: draft.sectors };
  const keptBy = (row: Row) => { const i = typed.indexOf(row); return scope && 'filters' in counted && i >= 0 ? countKept(held, scope, [counted.filters[i]]) : null; };
  const together = scope && 'filters' in counted && typed.length > 1 ? countKept(held, scope, counted.filters) : null;

  const setRows = (rows: Row[]) => setDraft((d) => ({ ...d, rows }));
  const count = draft.sectors.length;
  const away = opened ? undefined : 'max-sm:hidden';
  return (
    <div className="flex flex-col gap-3">
      {summary !== null ? (
        <div className={cn('flex items-start justify-between gap-3 sm:hidden', opened && 'border-b border-rule pb-2')}>
          <p className="min-w-0 pt-2.5 break-words">{inWords(query)}</p>
          <Button variant="quiet" className="-mr-4 shrink-0" aria-expanded={opened} aria-controls={formId} disabled={!hydrated} onClick={() => setOpenAt(opened ? null : here)}>{opened ? 'Close' : 'Change'}</Button>
        </div>
      ) : null}
      <div id={formId} ref={early} className={cn('flex flex-col gap-3', away)}>
        <form method="post" onSubmit={describe} className="flex flex-col gap-1">
          <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
            <Field label="Describe what you are looking for" className="min-w-0 max-sm:basis-full sm:flex-1 lg:flex-row lg:items-center lg:gap-3 lg:[&>label]:shrink-0">
              <Input name="text" data-enter-sends value={text} onChange={(e) => setText(e.target.value)} placeholder="debt to equity below 0.5, profit growth above 15%" />
            </Field>
            <Button type="submit" variant="secondary" className="sm:min-h-11" pending={parse.pending} disabled={!hydrated || text.trim().length < 3 || text.trim().length > 300}>Turn into filters</Button>
          </div>
          <LengthNote length={text.trim().length} max={300} then="to use it" />
          <ErrorText>{parse.error}</ErrorText>
          <div ref={explained} tabIndex={-1} role="status" className="text-sm outline-none empty:hidden">
            {parsed && parsed.understood.length > 0 ? <div><p>Understood. Change any of it below.</p><ul className="list-disc pl-5">{parsed.understood.map((t) => <li key={t}>{t.replace(/\s*You can change this\.$/, '')}</li>)}</ul></div> : null}
            {parsed && parsed.notUnderstood.length > 0 ? (
              <div className="mt-1 border-l-2 border-warn pl-3">
                <p className="font-semibold">Not understood, so not applied</p>
                <ul className="list-disc pl-5">{parsed.notUnderstood.map((t) => <li key={t}>{t}</li>)}</ul>
                <p className="text-ink-soft">Say which measure and what number, for example “debt to equity below 0.5”, or add a filter below.</p>
              </div>
            ) : null}
          </div>
        </form>

        <form method="post" onSubmit={apply} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
            <Field label="Market" className="max-sm:w-full sm:flex-row sm:items-center sm:gap-3">
              <Select className="sm:w-60" value={draft.country} onChange={(e) => setDraft((d) => ({ ...d, country: e.target.value as ScreenQuery['country'], rows: withMarket(d.rows, e.target.value as ScreenQuery['country']) }))}
                options={[{ value: 'ALL', label: 'India and United States' }, { value: 'IN', label: 'India' }, { value: 'US', label: 'United States' }]} />
            </Field>
            {sectors.length > 0 ? (
              <button type="button" aria-expanded={picking} aria-controls={`${formId}-sectors`} onClick={() => setPicking(!picking)} className="flex min-h-11 min-w-0 items-center gap-1.5 text-left">
                <span className="font-semibold">Sectors:</span><span className="min-w-0 truncate sm:max-w-80">{count === 0 ? 'all' : draft.sectors.join(', ')}</span><ChevronDown aria-hidden className={cn('size-4 shrink-0 text-ink-soft', picking && 'rotate-180')} />
              </button>
            ) : null}
          </div>
          {sectors.length > 0 ? (
            <div id={`${formId}-sectors`} role="group" aria-label="Sectors" hidden={!picking} className="border-y border-rule py-1">
              <div className="grid max-h-60 gap-x-4 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                {sectors.map((s) => (
                  <Checkbox key={s.sector} label={`${s.sector} (${s.count})`} checked={draft.sectors.includes(s.sector)}
                    onChange={(e) => setDraft((d) => ({ ...d, sectors: e.target.checked ? [...d.sectors, s.sector] : d.sectors.filter((x) => x !== s.sector) }))} />
                ))}
              </div>
            </div>
          ) : null}
          {draft.rows.length > 0 ? (
            <fieldset className="min-w-0">
              <legend className="sr-only">Filters</legend>
              <ul className="border-t border-rule">
                {draft.rows.map((row) => (
                  <FilterRow key={row.id} row={row} kept={keptBy(row)} onChange={(next) => setRows(draft.rows.map((r) => (r.id === row.id ? next : r)))} onRemove={() => setRows(draft.rows.filter((r) => r.id !== row.id))} />
                ))}
              </ul>
            </fieldset>
          ) : null}
          <ErrorText>{formError}</ErrorText>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button type="submit" pending={navigating} disabled={!hydrated || parse.pending}>Show companies</Button>
            <Button variant="secondary" disabled={!hydrated || draft.rows.length >= 12} onClick={() => setRows([...draft.rows, { id: Math.max(-1, ...draft.rows.map((r) => r.id)) + 1, metricKey: 'roe', operator: 'GTE', value: '', currency: currencyOf(draft.country) ?? 'INR' }])}>Add a filter</Button>
            {together ? <p className="tabular text-sm font-semibold">{typed.length === 2 ? 'Both' : `All ${typed.length}`} together keep {together.kept} of {plural(together.of, 'company', 'companies')}.</p>
              : draft.rows.length === 0 ? <p className="text-sm text-ink-soft">No filters yet, so this lists everything we cover.</p> : null}
          </div>
        </form>
      </div>
      {/* Outside the part a phone folds away, because a hidden message is never read out. */}
      <p role="status" className="text-sm empty:hidden">{note}</p>
      <p role="status" className="sr-only">{navigating ? 'Looking for companies' : summary}</p>
    </div>
  );
}
