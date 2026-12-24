import Link from 'next/link';
import type { ReactNode } from 'react';
import { amount } from '@/components/charts/amount';
import { Sparkline } from '@/components/charts/sparkline';
import { TradingViewChart } from '@/components/charts/trading-view-chart';
import { LinkButton } from '@/components/ui/button';
import type { CompanyView } from '@/contracts';
import { formatPercent } from '@/lib/format';
import { shortName } from './name';
import type { Explore } from './page-data';

const GET = [
  ['Ask it questions', 'Answers point to the page they came from, so you can check each one.'],
  ['Pull out the risks', 'What management says could go wrong, in its own words.'],
  ['Write your reasons', 'Save why you own it. Each reason is checked once there are figures to check it against.'],
] as const;

/** A page for a company we hold no figures for. Everything on it works today. */
export function Uncovered({ company, uploadHref, watch, explore }: { company: CompanyView; uploadHref: string; watch: ReactNode; explore: readonly Explore[] }) {
  const { instrument } = company;
  const name = shortName(instrument);
  return (
    <div className="space-y-14">
      <section aria-labelledby="price-title">
        <h2 id="price-title" className="mb-3 text-2xl">{name}, day by day</h2>
        <TradingViewChart exchange={instrument.exchange} symbol={instrument.symbol} name={name} />
      </section>
      <section aria-labelledby="none-title" className="grid gap-x-12 gap-y-6 rounded-md bg-pen-wash px-5 py-6 sm:px-8 sm:py-8 lg:grid-cols-[1fr_1.1fr]">
        <div>
          <h2 id="none-title" className="text-3xl">Bring its annual report and start today</h2>
          <p className="mt-3">We do not hold figures for this company yet, so there are none on this page. We would rather show nothing than an estimate.</p>
          <div className="mt-5 flex flex-wrap items-center gap-3"><LinkButton href={uploadHref} size="lg">Upload its annual report</LinkButton>{watch}</div>
          <p className="mt-4 text-sm text-ink-soft">Only you can see what you upload. Companies that people watch are the first we load when a source for them is connected.</p>
        </div>
        <ul className="divide-y divide-rule-strong/40 self-center">
          {GET.map(([title, text]) => <li key={title} className="py-3 first:pt-0 last:pb-0"><h3 className="text-lg">{title}</h3><p className="text-ink-soft">{text}</p></li>)}
        </ul>
      </section>
      {explore.length > 0 ? (
        <section aria-labelledby="explore-title">
          <h2 id="explore-title" className="text-2xl">Companies with figures you can explore now</h2>
          <ul className="mt-4 grid gap-x-10 sm:grid-cols-2">
            {explore.map(({ instrument: i, revenue, growth }) => (
              <li key={i.id} className="border-t border-rule-strong">
                <Link href={`/companies/${encodeURIComponent(i.exchange)}/${encodeURIComponent(i.symbol)}`} className="group grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-4 py-3">
                  <span><span className="font-display text-xl text-pen underline-offset-4 group-hover:underline">{shortName(i)}</span><span className="block text-sm text-ink-soft">{i.entityType === 'GENERAL' ? 'Sales' : 'Revenue'} {revenue ? amount(revenue.value, 'currency', revenue.currency === 'USD' ? 'USD' : 'INR') : 'not available'}{growth === null ? '' : `, ${growth >= 0 ? 'up' : 'down'} ${formatPercent(Math.abs(growth))} in a year`}</span></span>
                  <Sparkline values={revenue?.history ?? []} label={`${shortName(i)}, revenue`} unit="currency" currency={revenue?.currency === 'USD' ? 'USD' : 'INR'} height={48} className="w-full" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {company.dataGaps.length > 0 ? (
        <details className="border-y border-rule text-sm"><summary className="min-h-11 cursor-pointer py-3 font-semibold">Why there are no figures here</summary><ul className="max-w-prose list-disc space-y-1 pb-4 pl-5 text-ink-soft">{company.dataGaps.map((g) => <li key={g}>{g}</li>)}</ul></details>
      ) : null}
    </div>
  );
}
