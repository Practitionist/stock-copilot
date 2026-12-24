import type { Metadata } from 'next';
import Link from 'next/link';
import { textLink } from '@/components/ui/styles';
import { METRICS, type EntityKind, type MetricGroup, type MetricUnit } from '@/contracts';
import { REVERSE_DCF_ASSUMPTIONS } from '@/server/finance';
import { LENDER_SPECS, SPECS } from './examples';
import { FORMULAS } from './formulas';
import { loadExamples } from './load';
import { Steps } from './steps';
import { Worked } from './worked';

export const metadata: Metadata = { title: 'Methodology', description: 'How a board is filled, how answers are checked, how your own reports are read, each formula worked through with real figures, and what we cannot do.' };
export const dynamic = 'force-dynamic';

const GROUPS: [MetricGroup, string][] = [
  ['growth', 'Growth'], ['profitability', 'Profitability'], ['cash', 'Cash'], ['balance', 'Balance sheet'], ['valuation', 'Valuation'],
  ['forensic', 'Accounting and distress checks'], ['lender', 'Banks and lenders'], ['ownership', 'Ownership'],
];
const UNIT: Record<MetricUnit, string> = { percent: 'percent', ratio: 'a ratio', currency: 'money', score: 'a score', days: 'days', count: 'a count' };
const KIND: Record<EntityKind, string> = { GENERAL: 'companies', BANK: 'banks', NBFC: 'NBFCs', INSURER: 'insurers' };
const appliesTo = (kinds: readonly EntityKind[]) => (kinds.length === 4 ? 'all companies' : kinds.map((k) => KIND[k]).join(' and '));
const generalOnly = METRICS.filter((m) => !(m.appliesTo as readonly string[]).includes('BANK'));
const lenderOnly = METRICS.filter((m) => m.group === 'lender');

const SECTIONS = [['boards', 'How a board is filled'], ['checked', 'How answers are checked'], ['reports', 'How your report is read'], ['worked', 'Formulas worked through'], ['lenders', 'Banks and lenders'], ['limits', 'Known limits'], ['every', 'Every figure']] as const;
const H2 = 'mt-14 scroll-mt-24 border-t border-rule pt-8 text-2xl';

export default async function MethodologyPage() {
  const { general, lender, covered } = await loadExamples();
  const usd = REVERSE_DCF_ASSUMPTIONS.USD!, inr = REVERSE_DCF_ASSUMPTIONS.INR!;
  return (
    <>
      <h1 className="text-4xl">Methodology</h1>
      <p className="mt-3 max-w-2xl text-lg text-ink-soft">Code calculates the numbers. AI only explains them. Here is each step, with real companies, and what we cannot do.</p>
      <nav aria-label="On this page" className="mt-4 flex flex-wrap gap-x-5 border-y border-rule">
        {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} className="inline-flex min-h-11 items-center text-pen underline underline-offset-4">{label}</a>)}
      </nav>

      <h2 className="mt-10 text-2xl">From a filing to a figure</h2>
      <Steps label="From a filing to a figure" steps={[
        { title: 'Read', text: 'Statements come from filings or a licensed source, with period, unit and currency recorded. Group and standalone accounts are kept apart.' },
        { title: 'Check', text: 'Statements that fail basic accounting sums, such as assets equalling liabilities plus equity, are flagged.' },
        { title: 'Calculate', text: 'Each figure has a versioned formula. If an input is missing the answer is “Not available”, with the reason. Nothing is estimated.' },
        { title: 'Label', text: 'Every figure keeps its source, its date and the licence it is used under.' },
      ]} />

      <h2 id="boards" className={H2}>How a board is filled</h2>
      <p className="mt-2 max-w-prose text-ink-soft">A board stores what to show, never the numbers themselves. So the AI can choose a chart, but it cannot put a point on it.</p>
      <Steps label="How a board is filled" steps={[
        { title: 'Ask', text: 'You ask a question or give a short order, such as “add Wipro”. Short orders are read by plain rules, without AI.' },
        { title: 'Choose', text: 'The copilot picks blocks: which measure, which companies, how many years. Without AI, rules pick them.' },
        { title: 'Refuse', text: 'Code turns down what makes no sense, such as an unknown measure, or rupees and dollars on one axis.' },
        { title: 'Fill', text: 'Code reads every figure from our database, again each time you open the board. A gap stays a gap, with its reason.' },
      ]} />
      <p className="mt-4 max-w-prose text-ink-soft">A what-if is plain arithmetic on the last full year of accounts, with the numbers you typed. What you do not change carries on as it was. It is not a forecast, and it says nothing about the share price.</p>

      <h2 id="checked" className={H2}>How answers are checked</h2>
      <p className="mt-2 max-w-prose text-ink-soft">Every AI answer passes through these steps before you see it.</p>
      <Steps label="How an AI answer is checked" steps={[
        { title: 'Gather', text: 'The AI can only use what its tools return: calculated figures and passages from filings. It does not do arithmetic or browse the web.' },
        { title: 'Draft', text: 'It writes an answer and marks which source each statement comes from.' },
        { title: 'Match', text: 'Every number must match a figure or passage in that evidence, and every source mark must exist.' },
        { title: 'Screen', text: 'Advice wording, such as telling you to buy or sell, is rejected.' },
        { title: 'Show', text: 'A draft that fails gets one repair attempt. What still fails is removed and listed as a gap.' },
      ]} />
      <p className="mt-4 max-w-prose text-sm text-ink-soft">Text inside filings and uploads is treated as data, never as instructions to the AI.</p>

      <h2 id="reports" className={H2}>How your annual report is read</h2>
      <p className="mt-2 max-w-prose text-ink-soft">For an Indian company we do not cover, you can add its annual report as a PDF. The figures are used for you alone.</p>
      <Steps label="How your annual report is read" steps={[
        { title: 'Find', text: 'Code looks for the balance sheet, the profit and loss and the cash flow. A scanned page has no text to read, so it is not used.' },
        { title: 'Copy', text: 'Each printed figure is copied with its unit, such as lakh or crore, and its place on the page.' },
        { title: 'Match', text: 'Rows are matched to our lines by their names. With your consent, AI may suggest a match for a name we do not know. It sees names, not figures.' },
        { title: 'Check', text: 'Code checks that totals add up and that assets equal liabilities plus equity. You see what passed and what failed.' },
        { title: 'Confirm', text: 'You compare with the page, correct or leave out lines, and confirm. Before that, no chart or answer uses the figures.' },
      ]} />

      <h2 id="worked" className={H2}>Formulas worked through</h2>
      <p className="mt-2 mb-4 max-w-prose text-ink-soft">The amounts below come from our database, from each company’s latest yearly accounts. The answer is the same stored figure the company page shows.</p>
      {SPECS.map((spec, i) => <Worked key={spec.key} spec={spec} example={general[i] ?? null} />)}

      <h2 id="lenders" className={H2}>Banks and lenders</h2>
      <p className="mt-2 mb-4 max-w-prose text-ink-soft">A bank’s borrowing is its raw material, so the usual rules do not fit. {generalOnly.length} of our figures, including debt to equity, free cash flow and the Beneish and Altman checks, are not calculated for banks. {lenderOnly.length} lending measures are used instead.</p>
      {LENDER_SPECS.map((spec, i) => <Worked key={spec.key} spec={spec} example={lender[i] ?? null} />)}

      <h2 id="limits" className={H2}>Known limits</h2>
      <ul className="mt-3 grid gap-x-10 md:grid-cols-2">
        {[
          ['A matched number is not a right explanation', 'A check can show that a number appears in a source. It cannot show that the reason given for a change is right. Read the passage.'],
          ['Filings can be wrong', 'They are restated later, or scanned badly. Our copy is only as good as the source.'],
          ['Reading a report can go wrong', 'A figure can be matched to the wrong row and still add up. That is why you confirm before anything is used, and why your own figures are marked as yours.'],
          ['A flag is not a finding', 'Beneish, Piotroski and Altman are screens. A flag is a reason to look closer, and no flag is not a clean bill of health. Beneish and Altman do not work for lenders, so they are not calculated for them.'],
          ['“Growth already in the price” rests on our assumptions', `We assume a yearly return of ${inr.discountRatePct}% and long-run growth of ${inr.terminalGrowthPct}% for rupee accounts, and ${usd.discountRatePct}% and ${usd.terminalGrowthPct}% for US dollar accounts, over ${inr.years} years. Change them and the answer changes.`],
          ['Prices are not up to the second', 'Where we show prices they are end-of-day or delayed.'],
          ['Coverage is partial', `${covered ? `We hold figures for ${covered.IN} companies in India and ${covered.US} in the United States. ` : ''}Indian figures come only from annual reports those companies also file in the US; the rest of India waits for a data licence.`],
        ].map(([title, text]) => (
          <li key={title} className="border-t border-rule py-4"><h3 className="text-lg">{title}</h3><p className="mt-1 text-ink-soft">{text}</p></li>
        ))}
      </ul>
      <p className="mt-2">Errors we find are published on the <Link href="/corrections" className={textLink}>corrections page</Link>.</p>

      <h2 id="every" className={H2}>Every figure</h2>
      <p className="mt-2 mb-4 text-ink-soft">Open a group to see each figure, its formula and where it applies.</p>
      {GROUPS.map(([group, title]) => {
        const mine = METRICS.filter((m) => m.group === group);
        return (
          <details key={group} className="border-t border-rule last-of-type:border-b">
            <summary className="flex min-h-12 cursor-pointer items-center gap-2 hover:bg-sunken"><h3 className="text-lg">{title}</h3><span className="text-sm text-ink-faint">{mine.length === 1 ? '1 figure' : `${mine.length} figures`}</span></summary>
            <dl className="pb-3">
              {mine.map((m) => (
                <div key={m.key} className="grid gap-x-8 border-t border-rule py-3 md:grid-cols-[16rem_1fr]">
                  <dt className="font-semibold">{m.label}</dt>
                  <dd>
                    <p>{m.plain}.</p>
                    <p className="mt-1 text-sm text-ink-soft">{FORMULAS[m.key]}</p>
                    <p className="mt-1 text-[13px] text-ink-faint">Shown as {UNIT[m.unit]}. Applies to {appliesTo(m.appliesTo)}.</p>
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        );
      })}
    </>
  );
}
