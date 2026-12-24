import Link from 'next/link';
import { Sparkline } from '@/components/charts/sparkline';
import { colorVar, type ChartColor } from '@/components/charts/types';
import { LinkButton } from '@/components/ui/button';
import { accountingOf } from '@/features/company/basis';
import { shortName } from '@/features/company/name';
import { formatNumber, formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { LandingData, PlanTeaser, ScreenCompany } from './data';
import { ScreenGlimpse, type ScreenRule } from './screen';

const STEPS = [
  ['Ask', 'In plain English: its results, its filings, what changed.'],
  ['Check', 'Code works out the numbers. A tap on a yellow mark shows where each came from.'],
  ['Save your reasons', 'Say why you bought, with limits that can be tested.'],
  ['Get told', 'New results arrive, and your reasons are checked again.'],
] as const;
export function Steps() {
  return (
    <section aria-label="How it works">
      <ol className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="grid grid-cols-[auto_1fr] gap-x-3 border-t border-rule-strong pt-3"><span aria-hidden className="tabular font-display text-4xl leading-none text-pen">{i + 1}</span><span><strong className="font-display text-xl leading-none font-semibold">{title}</strong><span className="mt-1 block text-ink-soft">{text}</span></span></li>
        ))}
      </ol>
    </section>
  );
}

const COLUMNS: { key: string; label: string; color: ChartColor }[] = [{ key: 'revenue_cagr_5y', label: 'Growth a year', color: 1 }, { key: 'net_margin', label: 'Net margin', color: 2 }, { key: 'roe', label: 'ROE', color: 6 }];
const RULES: ScreenRule[] = [{ key: 'revenue_cagr_5y', above: 10, label: 'Sales growing over 10% a year' }, { key: 'net_margin', above: 15, label: 'Net margin over 15%' }, { key: 'roe', above: 20, label: 'ROE over 20%' }];
const GRID = 'grid grid-cols-3 items-center gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1.3fr)_8rem_repeat(3,minmax(0,1fr))] md:gap-x-6';

function ScreenRow({ c, tops, roeNote }: { c: ScreenCompany; tops: Record<string, number>; roeNote: string | null }) {
  const name = shortName(c.instrument);
  return (
    <Link href={`/companies/${c.instrument.exchange}/${c.instrument.symbol}`} className={cn(GRID, 'group py-3 hover:bg-surface')}>
      <span className="col-span-2 min-w-0 md:col-span-1"><span className="block truncate font-display text-xl text-pen underline-offset-4 group-hover:underline">{name}</span><span className="block truncate text-[13px] text-ink-soft">{[c.instrument.exchange, c.instrument.sector].filter(Boolean).join(' · ')}</span></span>
      <Sparkline values={c.revenue} label={`${name}, revenue`} unit="currency" currency={c.revenueCurrency === 'USD' ? 'USD' : 'INR'} height={40} className="w-full" />
      {COLUMNS.map(({ key, label, color }) => {
        const v = c.values[key] ?? null;
        return (
          <span key={key} className="min-w-0">
            <span className="block text-[13px] text-ink-soft md:sr-only">{label}</span><span className="tabular block font-semibold">{v === null ? 'Not available' : formatPercent(v)}</span>
            <span aria-hidden className="mt-1 block h-1.5 rounded-r-full bg-ink/8">{v !== null && v > 0 ? <span className="block h-full rounded-r-full" style={{ width: `${Math.min(100, (100 * v) / tops[key]!)}%`, background: colorVar(color) }} /> : null}</span>
            {key === 'roe' && roeNote ? <span className="mt-1 block text-[13px] leading-4 text-ink-soft">{roeNote}</span> : null}
          </span>
        );
      })}
    </Link>
  );
}
export function Screener({ data }: { data: LandingData }) {
  if (data.screen.length < 4) return null;
  // One very high value would flatten every other bar, so bars run to the third highest and anything above fills its track.
  const tops = Object.fromEntries(COLUMNS.map(({ key }) => { const v = data.screen.map((s) => s.values[key] ?? 0).sort((a, b) => b - a); return [key, Math.max(1, v[2] ?? v[0]!)]; }));
  // A merger paid in shares swells shareholders' money, so the ROE of that company needs its reason beside it.
  const merged = data.stories.filter((s) => s.mergerNote);
  const noteFor = (c: ScreenCompany) => { const s = merged.find((m) => m.instrument.id === c.instrument.id); return s ? `${accountingOf(s.lines) ?? ''}, after a merger`.replace(/^, a/, 'A') : null; };
  return (
    <section aria-labelledby="screen">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4"><h2 id="screen" className="max-w-2xl text-4xl sm:text-5xl">Narrow the list by what the accounts say</h2><LinkButton href="/signup?callbackUrl=%2Fscreener" variant="secondary">Open the screener</LinkButton></div>
      <div className="mt-7">
        <ScreenGlimpse rules={RULES} head={<div aria-hidden className={cn(GRID, 'pb-1.5 text-sm text-ink-soft max-md:hidden')}><span>Company</span><span>Revenue</span>{COLUMNS.map((c) => <span key={c.key}>{c.label}</span>)}</div>} rows={data.screen.map((c) => ({ id: c.instrument.id, values: c.values, row: <ScreenRow c={c} tops={tops} roeNote={noteFor(c)} /> }))} />
        <p className="mt-3 text-sm text-ink-soft">The line is revenue, year by year. Growth is the yearly average over five years. ROE is the yearly return on shareholders’ money. Bars stop at the third-highest value, so one very high value does not flatten the rest. Banks and retailers earn very different margins, so compare like with like.{merged.map((s) => ` ${shortName(s.instrument)}’s ROE follows ${accountingOf(s.lines) ?? 'its reported'} accounts. ${s.mergerNote!.split(/(?<=\.) /)[0]} That added to shareholders’ money, which lowers ROE.`)}</p>
      </div>
    </section>
  );
}

const REFUSE = [
  ['Buy, sell or hold', 'We never tell you which. No position sizes and no stop-losses either.'],
  ['Price targets', 'We never say what a share should cost, or where its price will go.'],
  ['Guessed numbers', 'If we do not have a figure, you see “Not available” and the reason.'],
  ['Borrowed voices', 'Nothing here is written in the name of a famous investor.'],
  ['Promised returns', 'Research can show you when you are wrong. It cannot promise you money.'],
] as const;
export function Refuse() {
  return (
    <section aria-labelledby="not" className="grid gap-x-14 gap-y-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <h2 id="not" className="text-4xl sm:text-5xl">What we don’t do</h2>
      <ul>
        {REFUSE.map(([no, why]) => (
          <li key={no} className="grid gap-x-8 border-t border-rule-strong py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] sm:items-baseline"><span className="font-display text-3xl text-ink-soft line-through decoration-down decoration-[3px]">{no}</span><span className="mt-1 text-lg">{why}</span></li>
        ))}
      </ul>
    </section>
  );
}

/** One dot for each question, so the size of a plan is something you can see. */
function Dots({ count, color }: { count: number; color: ChartColor }) {
  // Forty across fits the narrowest phone, so a dot is never cut off or left out.
  const across = 40, step = 7, full = Math.floor(count / across), rest = count % across;
  const dots = { backgroundImage: `radial-gradient(circle at 50% 50%, ${colorVar(color)} 2.3px, transparent 2.8px)`, backgroundSize: `${step}px ${step}px` };
  return <span aria-hidden className="block">{full ? <span className="block" style={{ ...dots, width: across * step, height: full * step }} /> : null}{rest ? <span className="block" style={{ ...dots, width: rest * step, height: step }} /> : null}</span>;
}
export function Plans({ plans }: { plans: readonly PlanTeaser[] }) {
  return (
    <section aria-labelledby="plans">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4"><h2 id="plans" className="text-4xl sm:text-5xl">Start free. Grow into it.</h2><LinkButton href="/pricing" variant="secondary">See plans and allowances</LinkButton></div>
      {plans.length ? (
        <ul className="mt-8 grid gap-x-10 gap-y-10 md:grid-cols-2 lg:grid-cols-3 lg:items-end">
          {plans.map((p, i) => <li key={p.id}><Dots count={p.quick} color={([3, 1, 4] as const)[i % 3]!} /><p className="mt-3 border-t border-rule-strong pt-2 font-display text-2xl">{p.name}</p><p className="text-ink-soft"><strong className="tabular text-ink">{formatNumber(p.quick)}</strong> questions a month, <strong className="tabular text-ink">{formatNumber(p.theses)}</strong> theses watched</p></li>)}
        </ul>
      ) : <p className="mt-4 max-w-2xl text-lg text-ink-soft">The free plan comes with a small monthly allowance of questions and tracked theses. Paid plans raise the limits.</p>}
      {plans.length ? <p className="mt-6 text-sm text-ink-soft">Each dot is one question a month. No plan runs longer than a year.</p> : null}
    </section>
  );
}

const places = (c: LandingData['coverage']) => [c.india ? `${c.india} Indian ${c.india === 1 ? 'company that also files' : 'companies that also file'} accounts in the US` : null, c.us ? `${c.us} US ${c.us === 1 ? 'company' : 'companies'}` : null].filter(Boolean).join(' and ');
export function Questions({ coverage }: { coverage: LandingData['coverage'] | null }) {
  const now = coverage ? places(coverage) : '';
  const faq = [
    ['Is this investment advice?', 'No. It is a tool for your own research. It is not registered as an investment adviser, and it does not take your circumstances into account.'],
    ['Which companies are covered?', `We use only filings and data we are allowed to use. ${now ? `Today we hold figures for ${now}. ` : ''}For other companies you can see the price chart where TradingView offers it, or upload an annual report and ask about it.`],
    ['What happens if the AI gets something wrong?', 'Every number and source in an answer is checked before you see it. What cannot be matched is removed and listed as a gap. Checks can still miss things, so read the source. Errors we find are listed on the corrections page.'],
    ['What is a thesis?', 'Your written reasons for owning a company, broken into points that can be tested against new results.'],
    ['Can I delete my data?', 'Yes. The privacy centre lets you see, download, correct and delete it, and says what the law requires us to keep.'],
  ] as const;
  return (
    <section aria-labelledby="faq" className="grid gap-x-14 gap-y-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <h2 id="faq" className="text-4xl sm:text-5xl">Questions</h2>
      <div className="border-t border-rule-strong">
        {faq.map(([q, a]) => <details key={q} className="border-b border-rule"><summary className="min-h-11 cursor-pointer py-3.5 text-lg font-semibold">{q}</summary><p className="max-w-prose pb-5 text-ink-soft">{a}</p></details>)}
      </div>
    </section>
  );
}
export function Close() {
  return (
    <section aria-labelledby="close" className="rounded-lg bg-pen px-6 py-10 text-on-pen sm:px-12 sm:py-14">
      <h2 id="close" className="max-w-2xl text-4xl sm:text-5xl">Write down why. We will remember.</h2>
      <Link href="/signup" className="mt-6 inline-flex min-h-12 items-center rounded-md bg-paper px-5 font-semibold text-ink outline-offset-4 hover:bg-surface focus-visible:outline-on-pen">Create a free account</Link>
    </section>
  );
}

/** Shown when there are no figures to draw: the idea as a drawing, with nothing that could pass for data. */
export function Sketch() {
  const line = 'M20 74 L100 58 L180 66 L260 50 L340 72 L420 112 L500 134';
  return (
    <figure className="mt-10">
      <svg role="img" aria-label="A drawing of a reason with a limit. A line runs above the limit, then falls below it, and the reason is marked broken." viewBox="0 0 520 190" className="w-full max-w-4xl">
        <rect x="0" y="20" width="520" height="74" fill="var(--up-wash)" /><rect x="0" y="94" width="520" height="64" fill="var(--down-wash)" />
        <line x1="0" x2="520" y1="94" y2="94" stroke="var(--ink)" strokeWidth="1.5" strokeDasharray="6 4" /><path d={line} fill="none" stroke="var(--viz-1)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        {[[20, 74], [100, 58], [180, 66], [260, 50], [340, 72]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="5" fill="var(--viz-1)" stroke="var(--paper)" strokeWidth="2" />)}
        {[[420, 112], [500, 134]].map(([x, y]) => <rect key={x} x={x! - 6} y={y! - 6} width="12" height="12" transform={`rotate(45 ${x} ${y})`} fill="var(--down)" stroke="var(--paper)" strokeWidth="2" />)}
      </svg>
      <figcaption className="mt-2 max-w-prose text-lg">You set a limit for each reason. While results stay on the right side, the reason is intact. When they cross it, you are told. <span className="block text-sm text-ink-soft">A drawing, not a company. Our figures could not be loaded just now, so none are shown.</span></figcaption>
    </figure>
  );
}
