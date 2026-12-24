import { Dial, DIAL_SCALES } from '@/components/charts/dial';
import { Sparkline } from '@/components/charts/sparkline';
import type { CompanyView, RedFlag } from '@/contracts';
import { formatPeriod } from '@/lib/format';
import { cn } from '@/lib/utils';
import { checksFor, flagParts, type Check } from './checks';
import { currentPoint, metricOf } from './figures';

const SEVERITY = { SERIOUS: { word: 'Serious', tone: 'border-down bg-down-wash', text: 'text-down' }, WATCH: { word: 'Watch', tone: 'border-warn bg-warn-wash', text: 'text-warn' }, INFO: { word: 'Note', tone: 'border-rule-strong bg-sunken', text: 'text-ink-soft' } } as const;

/** One flag with its other side: what we saw next to the ordinary ways it can happen. */
export function FlagCard({ flag, headingLevel = 3 }: { flag: RedFlag; headingLevel?: 3 | 4 }) {
  const Heading = `h${headingLevel}` as const;
  const s = SEVERITY[flag.severity], { means, when, ordinary } = flagParts(flag.explanation);
  return (
    <article className={cn('rounded-r-md border-l-4 px-4 py-4 sm:px-5', s.tone)}>
      <p className={cn('flex items-center gap-2 text-sm font-semibold', s.text)}>
        <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0" fill="currentColor"><path d="M2.5 1h1.6v14H2.5zM5 1.8h9l-2.2 3.6L14 9H5z" /></svg>
        {s.word} <span className="font-normal text-ink-soft">{formatPeriod(flag.periodEnd)}</span>
      </p>
      <Heading className="mt-1 text-xl">{flag.title}</Heading>
      <div className="mt-2 grid gap-x-8 gap-y-3 sm:grid-cols-2">
        <p>{means}</p>
        {ordinary ? <div><p className="font-semibold">Ordinary reasons for it</p><p className="text-ink-soft">{ordinary.replace(/^./, (c) => c.toUpperCase())}.</p></div> : null}
      </div>
      {when ? <p className="mt-3 text-[13px] text-ink-soft">Shown when {when}.</p> : null}
    </article>
  );
}

function Mark({ state }: { state: Check['state'] }) {
  return state === 'flag' ? <span className="inline-flex items-center gap-1.5 font-semibold text-warn"><svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="currentColor"><path d="M2.5 1h1.6v14H2.5zM5 1.8h9l-2.2 3.6L14 9H5z" /></svg>Flag</span>
    : <span className="inline-flex items-center gap-1.5 font-semibold text-up"><svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m2.5 8.5 3.5 3.5 7.5-8" /></svg>No flag</span>;
}

/** One row for each check that ran: what it covers, when it is raised, its history and its result. */
export function CheckRows({ checks }: { checks: readonly Check[] }) {
  return (
    <ul className="border-t border-rule-strong">
      {checks.map((c) => (
        <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 border-b border-rule py-3 sm:grid-cols-[minmax(0,1fr)_8rem_5.5rem_5.5rem]">
          <span><span className="font-semibold">{c.title}</span><span className="block text-[13px] text-ink-soft">{[c.span, c.rule].filter(Boolean).join('. ')}</span></span>
          <Sparkline className="w-full max-sm:hidden" values={c.history} label={`${c.title}, yearly`} unit={c.unit} color={c.state === 'flag' ? 'warn' : 'ink'} height={40} />
          <span className="tabular text-right text-lg font-semibold">{c.value}</span>
          <span className="text-sm max-sm:col-span-2"><Mark state={c.state} /></span>
        </li>
      ))}
    </ul>
  );
}

const DIALS = [['beneish_m', 'beneish'], ['altman_z', 'altman'], ['piotroski_f', 'piotroski']] as const;
export function RedFlagDashboard({ company }: { company: Pick<CompanyView, 'metrics' | 'redFlags' | 'instrument'> }) {
  const { instrument, metrics, redFlags } = company;
  const checks = checksFor({ metrics, redFlags, entityType: instrument.entityType, country: instrument.country });
  const dials = DIALS.flatMap(([key, scale]) => { const s = metricOf(metrics, key), now = currentPoint(metrics, key); return s && now ? [{ s, now, scale }] : []; });
  const ran = checks.filter((c) => c.state !== 'unknown');
  const missed = [...checks.filter((c) => c.state === 'unknown').map((c) => ({ title: c.title, reason: c.reason })), ...DIALS.flatMap(([key]) => { const s = metricOf(metrics, key); return s && !currentPoint(metrics, key) ? [{ title: s.definition.label, reason: s.latest?.reason ?? null }] : []; })];
  const count = ran.length + dials.length;
  return (
    <div className="space-y-8">
      <p className="font-display text-2xl">{count === 0 ? 'We could not run our checks on this company.' : redFlags.length === 0 ? count === 1 ? 'The one check we could run raised no flag.' : `None of the ${count} checks we could run raised a flag.` : `${redFlags.length === 1 ? 'One flag' : `${redFlags.length} flags`} from ${count} checks.`} <span className="block font-sans text-base font-normal text-ink-soft sm:mt-1">{count === 0 ? 'The data we read does not include the figures they need.' : redFlags.length === 0 ? 'That is not a clean bill of health. It means these particular patterns are absent.' : 'A flag is a reason to read more, not a finding against the company.'}</span></p>
      {redFlags.length > 0 ? <div className="space-y-4">{redFlags.map((f) => <FlagCard key={f.id} flag={f} />)}</div> : null}
      {count > 0 ? <div className={cn('grid gap-x-12 gap-y-8', dials.length === 1 && ran.length > 0 && 'items-center lg:grid-cols-[17rem_minmax(0,1fr)]')}>
        {dials.length > 0 ? (
          <div className={cn('grid gap-8', dials.length === 3 && 'sm:grid-cols-3', dials.length === 2 && 'sm:grid-cols-2')}>
            {dials.map(({ s, now, scale }) => <Dial key={s.definition.key} label={s.definition.label} value={now.value} scale={DIAL_SCALES[scale]} plain={`${s.definition.plain}. ${now.periodType === 'ANNUAL' ? 'Year' : '12 months'} to ${formatPeriod(now.periodEnd)}.`} />)}
          </div>
        ) : null}
        {ran.length > 0 ? (
          <CheckRows checks={ran} />
        ) : null}
      </div> : null}
      {missed.length > 0 ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-3 text-pen">{missed.length === 1 ? 'One check' : `${missed.length} checks`} could not be run</summary>
          <ul className="max-w-prose list-disc space-y-1 pl-5 text-ink-soft">{missed.map((m) => <li key={m.title}>{m.title}: {m.reason ?? 'No source we can use reports it.'}</li>)}</ul>
        </details>
      ) : null}
    </div>
  );
}
