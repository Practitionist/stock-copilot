import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { amount } from '@/components/charts/amount';
import { ChartFrame, ChartFrameSkeleton } from '@/components/charts/chart-frame';
import { LineArea } from '@/components/charts/line-area';
import { seriesTable } from '@/components/charts/tables';
import { LinkButton } from '@/components/ui/button';
import { textLink } from '@/components/ui/styles';
import type { InstrumentRef } from '@/contracts';
import { pick, valuesOf } from '@/features/company/figures';
import { shortName } from '@/features/company/name';
import { landingData } from '@/features/landing/data';

const inline = `${textLink} inline-flex min-h-11 items-center`;
function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 border-b border-rule py-4">
      <span aria-hidden className="font-display text-2xl text-ink-faint">{n}</span>
      <div className="min-w-0">
        <h2 className="text-xl break-words">{title}{done ? <span className="ml-2 font-sans text-sm font-semibold text-ink-soft">Done</span> : null}</h2>
        <div className="mt-1 max-w-prose text-ink-soft">{children}</div>
      </div>
    </li>
  );
}

const MEASURES = ['operating_margin', 'net_margin', 'casa'] as const;
/** A real company's figures with a made-up limit, so a new person sees what they will get. Said to be an example. */
async function Example({ followed }: { followed: readonly string[] }) {
  const stories = (await landingData())?.stories ?? [];
  const ordered = [...stories.filter((s) => followed.includes(s.instrument.id)), ...stories.filter((s) => s.instrument.id === 'NSE:INFY'), ...stories];
  for (const company of ordered) for (const key of MEASURES) {
    const c = pick(company.metrics, [key], 'ANNUAL', 8);
    const known = valuesOf(c, key).filter((v) => v !== null);
    if (known.length < 3) continue;
    const series = { ...c.series[0]!, name: c.series[0]!.name.replace(' (EBIT)', '') };
    const limit = Math.round(known.reduce((sum, v) => sum + v, 0) / known.length);
    const name = shortName(company.instrument);
    const measure = key === 'casa' ? 'low-cost deposit share' : series.name.toLowerCase();
    return (
      <section aria-labelledby="example">
        <h2 id="example" className="sr-only">Example of a checked reason</h2>
        <ChartFrame title={`Example, not yours: ${measure} at ${name} against a limit of ${amount(limit, 'percent')}`} subtitle={`We made up the limit (the average of these years). The figures are from the company’s own reports.`} source={c.source} className="[&_.viz-fade]:animate-none [&_.viz-wipe]:animate-none"
          table={seriesTable({ caption: `Example, ${name}, ${series.name}`, ...c, series: [series], unit: 'percent' })}>
          <LineArea label={`Example, ${name}, ${series.name} against a limit`} periods={c.periods} series={[series]} unit="percent" limit={{ value: limit, holds: 'above', label: 'Example limit' }} height={200} />
        </ChartFrame>
      </section>
    );
  }
  return null;
}

/** What someone with no thesis yet does first, in order. */
export function FirstSteps({ first, followed }: { first: InstrumentRef | undefined; followed: readonly string[] }) {
  const company = first ? `?company=${encodeURIComponent(first.id)}` : '';
  return (
    <div className="space-y-10">
      <ol>
        <Step n={1} title="Add a company you own or follow" done={Boolean(first)}>
          {first ? <p>You follow {first.name}{followed.length > 1 ? ` and ${followed.length - 1} more` : ''}. <Link href="/portfolio" className={inline}>Add what you own</Link></p>
            : <p className="flex flex-wrap gap-x-4"><Link href="/portfolio" className={inline}>Add your holdings</Link><Link href="/watchlists" className={inline}>Start a watchlist</Link></p>}
        </Step>
        <Step n={2} title={first ? `Write down why you follow ${first.name}` : 'Write down why you own it'}>
          <p>One or two reasons are enough, each with a limit you choose.</p>
          <div className="mt-2 flex flex-wrap items-center gap-3"><LinkButton href={`/theses/new${company}`} size="lg">Write my first thesis</LinkButton><Link href={`/ask${company}`} className={inline}>Ask a question first</Link></div>
        </Step>
        <Step n={3} title="Hear when a reason stops holding">
          <p>We check your reasons against each new result and tell you here and in your <Link href="/inbox" className={textLink}>inbox</Link>. Nothing is emailed.</p>
        </Step>
      </ol>
      <Suspense fallback={<ChartFrameSkeleton height={200} label="Loading an example" />}><Example followed={followed} /></Suspense>
    </div>
  );
}
