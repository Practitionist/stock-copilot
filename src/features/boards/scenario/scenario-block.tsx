'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { axisUnit } from '@/components/charts/geometry/scale';
import { NotAvailable } from '@/components/data/not-available';
import { Input } from '@/components/ui/input';
import { Popover } from '@/components/ui/popover';
import { Select } from '@/components/ui/select';
import { SCENARIO_NOTE, SCENARIO_YEARS, type BlockInput, type ResolvedBlock, type ScenarioAssumption, type ScenarioData, type ScenarioMeasure } from '@/contracts';
import { errorText } from '@/features/copilot/http';
import { formatNumber, formatPeriod, formatPercent } from '@/lib/format';
import { plainDigits } from '@/lib/typed-number';
import { cn } from '@/lib/utils';
import { NOW, ScenarioChart } from './chart';
import { drawable, firstMeasure, readBox, sentence, withBox } from './draft';

export type ScenarioRequest = Extract<BlockInput, { type: 'scenario' }>;
export interface ScenarioBlockProps {
  block: Extract<ResolvedBlock, { type: 'scenario' }>;
  /**
   * Saves changed assumptions, for example as an `updateBlock` operation, and gives this component the new block. The
   * server does the sums. Called on Enter or when a field is left, never twice at once. If it throws, the message is
   * shown here. Without it the block can only be read.
   */
  onChange?: (request: ScenarioRequest) => Promise<void>;
  /** On a shared page the assumptions belong to someone else. */
  shared?: boolean;
  /** Level of the one heading the block has. */
  headingLevel?: 2 | 3;
  /** For a frame that writes the heading itself. */
  hideHeading?: boolean;
}
const percent = (v: number) => `${formatNumber(v)}%`;
const RESULTS: Record<ScenarioData['model'], readonly ScenarioMeasure['key'][]> = { company: ['revenue', 'operatingProfit', 'netProfit', 'freeCashFlow'], lender: ['revenue', 'operatingProfit', 'netProfit', 'netMargin'] };

export function ScenarioBlock({ block, onChange, shared, headingLevel = 2, hideHeading }: ScenarioBlockProps) {
  const Heading = `h${headingLevel}` as const;
  const Frame = hideHeading ? 'div' : 'section';
  const { data, request } = block;
  const [picked, setPicked] = useState<ScenarioMeasure['key'] | null>(null);
  const yours = shared ? 'Their scenario' : 'Your scenario';
  const amounts = data ? drawable(data.measures) : [];
  const measure = amounts.find((m) => m.key === picked) ?? (data ? firstMeasure(data.measures) : null);
  const since = data?.assumptions.find((a) => a.now.since && a.now.value !== null)?.now.since;
  return (
    <Frame aria-label={hideHeading ? undefined : block.heading} className="@container min-w-0">
      {hideHeading ? null : <Heading className="text-xl">{block.heading}</Heading>}
      <p className={cn('break-after-avoid', !hideHeading && 'mt-0.5')}><span className="font-semibold">{sentence(request.assumptions, request.years)}.</span> <span className="text-sm text-ink-soft">{shared ? 'Assumptions chosen by the person who shared this, not a forecast.' : SCENARIO_NOTE}</span></p>
      {!data || !measure ? <p className="mt-3 border-y border-dashed border-rule-strong py-4 text-ink-soft">{block.reason}</p> : (
        <>
          {onChange ? <Fields data={data} request={request} onChange={onChange} /> : <Chosen data={data} />}
          {since ? <p className="mt-2 text-[13px] text-ink-soft">“{NOW}”: {since[0].toLowerCase() + since.slice(1)}</p> : null}
          <div className="mt-3 grid gap-x-8 gap-y-4 @2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="min-w-0">
              <div role="group" aria-label="Draw" className="mb-2 flex flex-wrap gap-x-4 print:hidden">
                {amounts.map((m) => <button key={m.key} type="button" aria-pressed={m === measure} onClick={() => setPicked(m.key)} className={cn('min-h-11 border-b-2 text-sm sm:min-h-7', m === measure ? 'border-pen font-semibold text-ink' : 'border-transparent text-ink-soft hover:text-ink')}>{m.label}</button>)}
              </div>
              <p className="hidden text-sm font-semibold print:block">{measure.label}</p>
              <ScenarioChart data={data} measure={measure} name={block.heading.replace(/^What if: /, '')} yours={yours} level={headingLevel === 2 ? 3 : 4} />
            </div>
            <Results data={data} yours={yours} />
          </div>
          <details open={!onChange || undefined} className="mt-2 text-[13px] text-ink-soft">
            <summary className="min-h-11 cursor-pointer py-1 text-pen sm:min-h-6">How this is worked out</summary>
            <ul className="mt-1 max-w-prose space-y-1">{block.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </details>
        </>
      )}
    </Frame>
  );
}

/** Four results at the end of the scenario. One unit for the whole table, so the figures stay short. */
function Results({ data, yours }: { data: ScenarioData; yours: string }) {
  const last = data.aheadEnds.length - 1;
  const rows = RESULTS[data.model].map((key) => data.measures.find((m) => m.key === key)!);
  const cells = (m: ScenarioMeasure) => [[m.reported.at(-1), m.why.reported], [m.now[last], m.why.now], [m.yours[last], m.why.yours]] as const;
  const unit = axisUnit(rows.filter((m) => m.unit === 'currency').flatMap((m) => cells(m).map(([v]) => v)), 'currency', data.currency);
  const digits = Math.max(0, ...rows.flatMap((m) => (m.unit === 'currency' ? cells(m).map(([v]) => Math.abs(v ?? 0)) : []))) / unit.divisor >= 1000 ? 0 : 2;
  const short = (v: number) => formatPercent(v / unit.divisor, { digits }).slice(0, -1);
  const year = (end: string) => formatPeriod(end);
  return (
    <table className="tabular w-full self-start text-sm">
      <caption className="sr-only">Results in {unit.caption}: the last reported year, and the year to {year(data.aheadEnds[last])} in both cases</caption>
      <thead>
        <tr className="border-b border-rule-strong align-bottom text-[13px] leading-4 text-ink-soft">
          <td className="py-1.5">{unit.caption}</td>
          {[['Reported', data.reportedEnds.at(-1)!], ['As now', data.aheadEnds[last]], [yours.replace(' scenario', 's'), data.aheadEnds[last]]].map(([name, end]) => <th key={name} scope="col" className="py-1.5 pl-2 text-right font-semibold">{name}<span className="block font-normal whitespace-nowrap">{year(end)}</span></th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => {
          const values = cells(m);
          const none = values[1][0] == null && values[2][0] == null;
          return (
            <tr key={m.key} className="border-b border-rule">
              <th scope="row" className="py-1.5 text-left font-normal whitespace-nowrap">{m.label}</th>
              {none ? <td colSpan={3} className="py-1.5 pl-2 text-right text-[13px] text-ink-soft">{gapText(m, data)}</td>
                : values.map(([v, why], i) => <td key={i} className={cn('py-1.5 pl-2 text-right', i === 2 && 'font-semibold')}>{v == null ? <NotAvailable reason={why} /> : m.unit === 'percent' ? formatPercent(v) : short(v)}</td>)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
/** What to add to see the row, instead of three times "Not available". */
function gapText(m: ScenarioMeasure, data: ScenarioData): string {
  const gaps = data.assumptions.filter((a) => a.used.value === null).map((a) => a.label.toLowerCase());
  return gaps.length && m.key === 'freeCashFlow' ? `Needs ${gaps.join(' and ')}, which its accounts do not show` : m.why.yours ?? m.why.now ?? '';
}

/** To read only: what was chosen. The rest is one line. */
function Chosen({ data }: { data: ScenarioData }) {
  const own = data.assumptions.filter((a) => a.used.origin === 'YOURS');
  return (
    <div className="mt-2 text-sm">
      {own.length ? <ul className="flex flex-wrap gap-x-6 gap-y-1">{own.map((a) => <li key={a.key}><span className="text-ink-soft">{a.label}</span> <span className="tabular font-semibold">{percent(a.used.value!)}</span>{a.now.value === null ? null : <span className="tabular text-ink-soft"> (now {percent(a.now.value)})</span>}</li>)}</ul> : null}
      <p className="mt-1 text-ink-soft">{own.length ? 'All other assumptions are' : 'All assumptions are'} as reported in the last accounts, or worked out from them.</p>
    </div>
  );
}

const YEAR_OPTIONS = Array.from({ length: SCENARIO_YEARS.max }, (_, i) => ({ value: String(i + 1), label: `${i + 1} ${i ? 'years' : 'year'}` }));
type Next = Pick<ScenarioRequest, 'assumptions' | 'years'>;
const keyOf = ({ assumptions, years }: Next): string => JSON.stringify([years, ...Object.entries(assumptions).sort(([x], [y]) => x.localeCompare(y))]);
/** Small fields that apply on Enter or when they are left. */
function Fields({ data, request, onChange }: { data: ScenarioData; request: ScenarioBlockProps['block']['request']; onChange: NonNullable<ScenarioBlockProps['onChange']> }) {
  /** Only what is being typed. Everything else shows what the server used. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const save = useRef(onChange);
  /** What is on the server, or on its way there. A field left during a save adds to it instead of undoing it. */
  const wanted = useRef<Next>({ assumptions: request.assumptions, years: request.years });
  const busy = useRef(false);
  /** What the screen shows now. */
  const shown = useRef('');
  useEffect(() => { save.current = onChange; shown.current = keyOf(request); if (!busy.current) wanted.current = { assumptions: request.assumptions, years: request.years }; });

  const apply = async (change: (now: Next) => Next, done: () => void) => {
    const next = change(wanted.current);
    if (keyOf(next) === keyOf(wanted.current)) { done(); return; }
    wanted.current = next;
    if (busy.current) return;
    busy.current = true; setSaving(true); setProblem(null);
    const { companyId, title } = request;
    try {
      for (let sent: Next | null = null; sent !== wanted.current;) {
        sent = wanted.current;
        await save.current({ type: 'scenario', companyId, ...(title ? { title } : {}), ...sent });
        // The next change goes on top of the new version, so wait until the screen has taken it in.
        for (let i = 0; i < 100 && shown.current !== keyOf(sent); i += 1) await new Promise((r) => setTimeout(r, 10));
      }
      setTyped((t) => Object.fromEntries(Object.entries(t).filter(([k]) => document.activeElement?.id === `${id}-${k}`)));
    } catch (e) { setProblem(errorText(e)); } finally { busy.current = false; setSaving(false); }
  };
  const forget = (key: string) => setTyped((t) => { const rest = { ...t }; delete rest[key]; return rest; });
  const commit = (a: ScenarioAssumption) => {
    const text = typed[a.key];
    if (text === undefined) return;
    const box = readBox(a, text);
    setErrors((e) => { const rest = { ...e }; delete rest[a.key]; return box.error === null ? rest : { ...rest, [a.key]: box.error }; });
    if (box.error === null) void apply((now) => ({ ...now, assumptions: withBox(now.assumptions, a.key, box.own) }), () => forget(a.key));
  };
  const field = (a: ScenarioAssumption) => {
    const text = typed[a.key] ?? (a.used.value === null ? '' : plainDigits(a.used.value));
    const box = readBox(a, text), own = box.error === null && box.own !== null, input = `${id}-${a.key}`, error = errors[a.key];
    return (
      <div key={a.key} className="min-w-0 @md:w-44">
        <div className="flex items-center gap-1 text-[13px] leading-5">
          <label htmlFor={input} className="truncate font-semibold">{a.label}</label>
          <Popover trigger="?" title={a.label} triggerClassName="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[13px] text-pen hover:bg-pen-wash" triggerProps={{ 'aria-label': `About ${a.label.toLowerCase()}` }}>
            {a.plain}. {a.now.value === null ? a.now.reason : `Now ${percent(a.now.value)}: ${a.now.how[0].toLowerCase()}${a.now.how.slice(1)}.`}
          </Popover>
        </div>
        <span className="relative block">
          <Input id={input} inputMode="decimal" autoComplete="off" value={text} aria-invalid={error ? true : undefined} aria-describedby={`${input}-say`} className="tabular py-1 pr-7 sm:min-h-9" onChange={(e) => setTyped((t) => ({ ...t, [a.key]: e.target.value }))} onBlur={() => commit(a)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(a); } else if (e.key === 'Escape') { forget(a.key); setErrors((x) => { const rest = { ...x }; delete rest[a.key]; return rest; }); } }} />
          <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-faint">%</span>
        </span>
        <p id={`${input}-say`} className={cn('mt-0.5 text-[13px] leading-4', error ? 'font-semibold text-down' : 'text-ink-soft')}>{error ?? (own ? <><span className="font-semibold text-pen">Yours</span>{a.now.value === null ? '' : `, now ${percent(a.now.value)}`}</> : a.now.value === null ? 'Not in its accounts' : a.now.origin === 'REPORTED' ? 'Reported' : 'Worked out')}</p>
      </div>
    );
  };
  const first = data.assumptions.slice(0, 2), more = data.assumptions.slice(2);
  const own = Object.keys(request.assumptions).length > 0;
  const small = 'min-h-11 text-sm font-semibold text-pen underline-offset-4 hover:underline sm:min-h-9';
  return (
    <div className="mt-2">
      <div className="grid grid-cols-2 items-start gap-x-4 gap-y-2 @md:flex @md:flex-wrap">
        {first.map(field)}
        <div className="@md:w-28"><label htmlFor={`${id}-years`} className="block text-[13px] leading-6 font-semibold">Years ahead</label><Select id={`${id}-years`} className="[&_select]:py-1 sm:[&_select]:min-h-9" options={YEAR_OPTIONS} value={String(request.years)} onChange={(e) => { const years = Number(e.target.value); void apply((now) => ({ ...now, years }), () => undefined); }} /></div>
        <div className="flex flex-wrap gap-x-4 pt-6">
          <button type="button" aria-expanded={open} aria-controls={`${id}-more`} className={small} onClick={() => setOpen(!open)}>{open ? 'Fewer assumptions' : 'More assumptions'}</button>
          {own ? <button type="button" className={small} onClick={() => { setTyped({}); setErrors({}); void apply((now) => ({ ...now, assumptions: {} }), () => undefined); }}>Reset</button> : null}
        </div>
      </div>
      <div id={`${id}-more`} hidden={!open} className="mt-2 grid-cols-2 items-start gap-x-4 gap-y-2 not-[[hidden]]:grid @md:not-[[hidden]]:flex @md:flex-wrap">{more.map(field)}</div>
      <p role="status" className="sr-only">{saving ? 'Working it out' : sentence(request.assumptions, request.years)}</p>
      {problem ? <p role="alert" className="mt-2 text-sm font-semibold text-down">{problem}</p> : null}
    </div>
  );
}
