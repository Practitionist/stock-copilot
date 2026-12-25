import Link from 'next/link';
import type { ReactNode } from 'react';
import { textLink } from '@/components/ui/styles';
import { PLAN_SECTIONS } from '@/contracts';
import { BRAND } from '@/lib/brand';
import { formatNumber } from '@/lib/format';
import { MAX_UPLOAD_MB } from '@/lib/upload-limit';
import { AskForm } from './ask-form';
import { Panel } from './board-view';
import type { Covered, LandingData } from './data';
import { EXAMPLE_PAGE } from './example-page';

/** One idea with the thing itself under it. */
export function Section({ id, title, text, children }: { id: string; title: string; text: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="max-w-3xl text-[1.625rem] leading-tight sm:text-4xl">{title}</h2>
      <p className="mt-2 mb-6 max-w-2xl text-ink-soft sm:text-lg">{text}</p>
      {children}
    </section>
  );
}

/** Written by us as an example, and it says so. The parts of the board are the ones a report can fill. */
const PLAN = ['Look up eight years of Wipro’s sales, margins and cash', 'Follow the money from sales to profit in the latest year', 'Run the accounting checks'];
export function Report({ flow }: { flow: NonNullable<LandingData['flow']> }) {
  const block = flow.board.blocks[0];
  return (
    <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-8">
      <div className="self-start">
        <p className="text-sm font-semibold text-pen">An example plan, written by us</p>
        <ol className="mt-2 divide-y divide-rule border-y border-rule">
          {PLAN.map((step, i) => <li key={step} className="flex gap-3 py-3"><span aria-hidden className="tabular font-semibold text-ink-faint">{i + 1}</span>{step}</li>)}
        </ol>
        <p className="mt-3 text-sm text-ink-soft"><span className="font-semibold text-ink">For the board:</span> {[PLAN_SECTIONS.tiles, PLAN_SECTIONS.chart, PLAN_SECTIONS.moneyFlow, PLAN_SECTIONS.redFlags].join(', ').toLowerCase()}</p>
        <p className="mt-3 text-sm text-ink-soft">Reword a step, take one out or add your own. It counts against your allowance only when you start it.</p>
      </div>
      {block ? <div className="@container min-w-0 rounded-xl bg-sunken p-3 sm:p-4"><Panel block={block} board={flow.board} /></div> : null}
    </div>
  );
}

const PARTS = [['assets', 'Total assets'], ['equity', 'Total equity'], ['liabilities', 'Total liabilities']] as const;
const crore = (v: number) => `₹${formatNumber(v)} crore`;
/** A drawing of a page beside what is copied from it. The page is made up and says so. */
export function OwnReport() {
  const { lines, ...totals } = EXAMPLE_PAGE;
  return (
    <div className="grid gap-4 md:grid-cols-2 md:gap-8">
      <figure className="rounded-xl bg-sunken p-3 sm:p-5">
        <div className="border border-rule bg-surface px-4 py-5 sm:px-6">
          <table className="tabular w-full text-sm">
            <caption className="mb-3 text-left font-semibold">Consolidated balance sheet <span className="block text-[13px] font-normal text-ink-soft">₹ in crore</span></caption>
            {PARTS.map(([part, total]) => (
              <tbody key={part}>
                {lines.filter((l) => l.part === part).map((l) => <tr key={l.label}><th scope="row" className="py-1 text-left font-normal">{l.label}</th><td className="py-1 text-right">{formatNumber(l.value)}</td></tr>)}
                <tr className="border-y border-rule-strong font-semibold"><th scope="row" className="py-1.5 text-left"><span className="bg-marker px-1 text-on-marker">{total}</span></th><td className="py-1.5 text-right"><span className="bg-marker px-1 text-on-marker">{formatNumber(totals[part])}</span></td></tr>
              </tbody>
            ))}
          </table>
        </div>
        <figcaption className="mt-2 text-sm font-semibold text-pen">A made-up page, to show how reading works</figcaption>
      </figure>
      <div className="self-center">
        <ol className="divide-y divide-rule border-y border-rule">
          <li className="py-4"><h3 className="text-lg">We copy the printed figures</h3><p className="mt-0.5 text-ink-soft">Each one stays marked on its page, so you can compare.</p></li>
          <li className="py-4"><h3 className="text-lg">Code checks that they add up</h3><p className="tabular mt-0.5 text-ink-soft">Here, equity of {crore(totals.equity)} and liabilities of {crore(totals.liabilities)} make {crore(totals.assets)}. That equals the assets.</p></li>
          <li className="py-4"><h3 className="text-lg">You confirm</h3><p className="mt-0.5 text-ink-soft">Until then nothing is used. After that you can chart the company and ask about it. Only you see it.</p></li>
        </ol>
        <p className="mt-3 text-sm text-ink-soft">Works with PDFs whose text can be selected, up to {MAX_UPLOAD_MB} MB. A scanned page cannot be read yet.</p>
      </div>
    </div>
  );
}

const REFUSE = [
  ['Buy, sell or hold', 'We show the evidence. You decide.'],
  ['Share-price targets', 'We never say what a share should cost, or where its price will go.'],
  ['Guessed numbers', 'If we do not have a figure, you see “Not available” and the reason.'],
  ['Promised returns', 'Research can make a decision clearer. It cannot promise you money.'],
] as const;
export function Refuse() {
  return (
    <section aria-labelledby="not" className="grid gap-x-12 gap-y-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <h2 id="not" className="text-[1.625rem] leading-tight sm:text-4xl">What you will not find here</h2>
      <dl className="border-t border-rule">
        {REFUSE.map(([no, why]) => <div key={no} className="grid gap-x-8 border-b border-rule py-3.5 sm:grid-cols-[14rem_minmax(0,1fr)]"><dt className="font-semibold">{no}</dt><dd className="text-ink-soft">{why}</dd></div>)}
      </dl>
    </section>
  );
}

function Names({ title, companies }: { title: string; companies: readonly Covered[] }) {
  return (
    <div>
      <h3 className="text-lg">{title}</h3>
      <ul className="mt-1 flex flex-wrap gap-x-5">{companies.map((c) => <li key={c.id}><Link href={c.href} prefetch={false} className={`${textLink} inline-flex min-h-11 items-center sm:min-h-9`}>{c.name}</Link></li>)}</ul>
    </div>
  );
}
export function Coverage({ covered }: { covered: readonly Covered[] }) {
  const india = covered.filter((c) => c.country === 'IN'), us = covered.filter((c) => c.country === 'US');
  return (
    <Section id="coverage" title={`${covered.length} companies today, and any report you bring`} text="We use only figures we are allowed to show. The rest of India waits for a data licence, and we would rather say so than show a guess.">
      <div className="grid gap-x-12 gap-y-6 border-t border-rule pt-5 md:grid-cols-3">
        <Names title={`India (${india.length})`} companies={india} />
        <Names title={`United States (${us.length})`} companies={us} />
        <div><h3 className="text-lg">Your own reports</h3><p className="mt-1.5 text-ink-soft">Add the annual report of any other Indian company. Its figures are for your eyes only.</p></div>
      </div>
      <p className="mt-4 text-sm text-ink-soft">The Indian figures come from the yearly reports these companies also file in the US, so they can differ a little from their Indian accounts. For seven private sector banks, HDFC Bank among them, we also hold bad loans, margins and other ratios from the banks’ own reports.</p>
    </Section>
  );
}

const faq = (registration: string | null) => [
  ['Is this investment advice?', `No. It is a tool for your own research and does not know your situation. ${registration ? `SEBI Research Analyst registration ${registration}.` : `${BRAND.name} is not registered with SEBI as a research analyst or investment adviser.`}`],
  ['What if the AI gets something wrong?', 'Code compares the numbers and sources in an answer with our records before you see it. What does not match is taken out and listed as a gap. A check can still miss a wrong explanation, so open the source.'],
  ['Where do the numbers on a board come from?', 'From our database, each time you open the board. The AI chooses what to show. It cannot write a number on a chart.'],
  ['Can I delete my data?', 'Yes. The privacy centre lets you see, download, correct and delete it, and says what the law makes us keep.'],
] as const;
export function Questions({ registration }: { registration: string | null }) {
  return (
    <section aria-labelledby="faq" className="grid gap-x-12 gap-y-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <h2 id="faq" className="text-[1.625rem] leading-tight sm:text-4xl">Common questions</h2>
      <div className="border-t border-rule">
        {faq(registration).map(([q, a]) => <details key={q} className="border-b border-rule"><summary className="min-h-11 cursor-pointer py-3 font-semibold">{q}</summary><p className="max-w-prose pb-4 text-ink-soft">{a}</p></details>)}
      </div>
    </section>
  );
}

export function Close({ free }: { free: LandingData['free'] }) {
  return (
    <section aria-labelledby="close" className="rounded-xl bg-pen-wash px-4 py-8 sm:px-10 sm:py-12">
      <h2 id="close" className="text-[1.625rem] leading-tight sm:text-4xl">What do you want to know?</h2>
      <p className="mt-2 max-w-xl text-ink-soft">{free ? `The free plan gives you ${formatNumber(free.quick)} questions a month and one full report to try. ` : 'There is a free plan. '}No card needed. <Link href="/pricing" className={textLink}>See all plans</Link></p>
      <AskForm id="ask-close" className="mt-5 max-w-2xl" label="Your question" />
    </section>
  );
}
