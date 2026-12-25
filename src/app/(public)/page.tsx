import type { Metadata } from 'next';
import { withoutDatabase } from '@/lib/database-url';
import { AskForm } from '@/features/landing/ask-form';
import { landingData } from '@/features/landing/data';
import { Replay } from '@/features/landing/replay';
import { Close, Coverage, OwnReport, Questions, Refuse, Report, Section } from '@/features/landing/sections';
import { Sources } from '@/features/landing/sources';
import { Talk } from '@/features/landing/talk';
import { WhatIf } from '@/features/landing/what-if';
import { policy } from '@/server/policy';

export const metadata: Metadata = {
  description: 'Ask about a company in plain English. The copilot fills a board with charts from company filings, and every number opens its source. A research tool, not advice.',
  alternates: { canonical: '/' },
};

export default async function LandingPage() {
  const data = await landingData();
  return (
    <div data-wide className="space-y-20 sm:space-y-24">
      <div className="sm:-mt-4">
        <div className="mb-5 grid gap-x-12 gap-y-3 sm:mb-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-end">
          <h1 className="text-[1.75rem] leading-[1.1] tracking-[-0.02em] sm:text-5xl"><span className="block">Ask about a company. </span><span className="block">See the answer in charts.</span></h1>
          <p className="text-ink-soft sm:text-lg">Type a question in plain English. The copilot fills a board from company filings, and every number opens its source.</p>
        </div>
        {data ? <Replay demos={data.demos} ask={<AskForm id="ask-top" />} /> : (
          <div className="rounded-xl border border-rule-strong p-4 sm:p-6"><AskForm id="ask-top" className="max-w-2xl" />{withoutDatabase() ? null : <p className="mt-4 text-ink-soft">We could not load the example just now, so none is shown.</p>}</div>
        )}
      </div>
      {data?.facts.length ? <Section id="sources" title="Every number opens its source" text="A yellow mark means there is a filing behind the number. Pick one to see it."><Sources facts={data.facts} /></Section> : null}
      {data?.talk ? <Section id="talk" title="Change the board by talking" text="Add a company, look further back, or ask for bars. The board changes while you watch, and undo is always there."><Talk talk={data.talk} /></Section> : null}
      {data?.whatIf ? <Section id="what-if" title="Try your own what-if" text="What happens to profit if sales grow faster, or costs rise? Type a number and look. These are your assumptions, never our forecast."><WhatIf given={data.whatIf} /></Section> : null}
      {data?.flow ? <Section id="report" title="A full report starts with a plan" text="Before any big piece of work, the copilot tells you what it will look at. You change the plan or start it."><Report flow={data.flow} /></Section> : null}
      <Section id="own" title="Bring any Indian company’s annual report" text="We do not hold figures for most Indian companies yet. Add the PDF of the annual report and work with the numbers in it."><OwnReport /></Section>
      <Refuse />
      {data?.covered.length ? <Coverage covered={data.covered} /> : null}
      <Questions registration={policy().registrationNumber} />
      <Close free={data?.free ?? null} />
    </div>
  );
}
