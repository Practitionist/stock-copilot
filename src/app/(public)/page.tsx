import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { FlowChart } from '@/features/company/charts';
import { shortName } from '@/features/company/name';
import { CandlePicker } from '@/features/landing/candles';
import { landingData } from '@/features/landing/data';
import { Flags } from '@/features/landing/flags';
import { Demo, Headline, heroTabs } from '@/features/landing/hero';
import { Close, Plans, Questions, Refuse, Screener, Sketch, Steps } from '@/features/landing/sections';
import { Watch } from '@/features/landing/watch';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { alternates: { canonical: '/' } };

/** A band across the whole window. A shadow has no width of its own, so it never adds a sideways scroll. */
function Band({ className, children }: { className: string; children: ReactNode }) {
  return <div className={cn('py-14 shadow-[0_0_0_100vmax_var(--paper)] [clip-path:inset(0_-100vmax)] [--viz-paper:var(--paper)] bg-paper text-ink sm:py-20', className)}>{children}</div>;
}

export default async function LandingPage() {
  const data = await landingData();
  const tabs = heroTabs(data?.stories ?? []);
  const find = (id: string) => data?.stories.find((s) => s.instrument.id === id);
  const bank = find('NSE:HDFCBANK'), flowOf = find('NSE:DRREDDY') ?? find('NSE:INFY') ?? find('NASDAQ:AAPL');
  return (
    <div data-wide className="space-y-20 sm:space-y-28">
      <div className="sm:-mt-4"><Headline />{tabs.length ? <Demo tabs={tabs} /> : <Sketch />}</div>
      <Steps />
      {bank ? <Watch company={bank} /> : null}
      {flowOf ? (
        <Band className="[--paper:var(--sunken)]">
          <section aria-labelledby="flow">
            <h2 id="flow" className="text-4xl sm:text-5xl">Follow the money through {shortName(flowOf.instrument)}</h2>
            <FlowChart className="mt-7" name={shortName(flowOf.instrument)} metrics={flowOf.metrics} lines={flowOf.lines} periodType="ANNUAL" height={400} />
          </section>
        </Band>
      ) : null}
      <Flags stories={data?.stories ?? []} />
      <Band className="dark">
        <section aria-labelledby="candles">
          <h2 id="candles" className="text-4xl sm:text-5xl">Candlesticks, when you want them</h2>
          <p className="mt-3 mb-6 max-w-2xl text-lg text-ink-soft">Daily price charts from TradingView, for Indian companies listed on BSE and for US ones. Prices stay out of our sums.</p>
          <CandlePicker />
        </section>
      </Band>
      {data ? <Screener data={data} /> : null}
      <Refuse />
      <Plans plans={data?.plans ?? []} />
      <Questions coverage={data?.coverage ?? null} />
      <Close />
    </div>
  );
}
