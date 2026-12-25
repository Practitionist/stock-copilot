import type { Metadata } from 'next';
import Link from 'next/link';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { textLink } from '@/components/ui/styles';
import { Steps } from '../steps';
import { EXAMPLE } from './example';

export const metadata: Metadata = { title: 'How we check answers', description: 'What code checks in an AI answer before you see it, what happens to what fails, and what nobody has checked.' };

const H2 = 'mt-12 border-t border-rule pt-8 text-2xl';

/** Each line is true of src/server/ai/validation. Change it together with the checker. */
const CHECKED = [
  ['Figures', 'Each amount, percentage or ratio must match a source the answer points to, apart from rounding.'],
  ['What a figure belongs to', 'When the sentence names a company, year or measure, it must be the one the figure is for.'],
  ['Rises and falls', 'If the answer says a figure rose, fell or improved, code compares it with the earlier figure.'],
  ['Profit, loss and debt', 'If the answer says a company made a loss, or has no debt, code looks at the figure itself.'],
  ['One company against another', 'When our figures are used to say that one company is higher or lower than another, both must be there, for the same year and in the same currency, and agree.'],
  ['Quotes', 'A quote of three words or more must stand in the source, word for word.'],
  ['Sources', 'Each statement must point to a source we looked up for your question.'],
  ['Reasons and accusations', 'A reason, or a serious word such as fraud, needs a passage from a filing with matching words.'],
  ['Advice', 'Wording that tells you to buy, sell or hold is refused. A second AI then reads the answer for hints of advice.'],
] as const;

const NOT_CHECKED = [
  ['Whether the conclusion is wise', 'Correct figures can still lead to a poor conclusion. That judgement is yours.'],
  ['Whether the company’s accounts are right', 'We test basic sums, such as assets equalling liabilities plus equity. Wrong accounts can still add up.'],
  ['Whether something important was left out', 'We check what the answer says, not what it leaves unsaid.'],
  ['Whether a source was understood', 'Code compares words, not meaning. An answer can use the right words and still misread them.'],
  ['Tone', 'A true sentence can sound better or worse than the facts deserve.'],
  ['Small counts and loose words', 'A count such as “three plants” is not compared with the source. “Margin” alone can mean more than one measure.'],
  ['Whether a figure is the newest or was read correctly', 'Newer accounts may be out. A figure read from a PDF can come from the wrong row. Look at the date and the page.'],
] as const;

function List({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="mt-4 border-b border-rule">
      {items.map(([title, text]) => <div key={title} className="grid gap-x-8 border-t border-rule py-3 sm:grid-cols-[15rem_minmax(0,1fr)]"><dt className="font-semibold">{title}</dt><dd className="text-ink-soft">{text}</dd></div>)}
    </dl>
  );
}

export default function HowWeCheckPage() {
  return (
    <div className="max-w-4xl">
      <h1 className="text-4xl">How we check answers</h1>
      <p className="mt-3 max-w-2xl text-lg text-ink-soft">AI can write a wrong sentence that sounds right. So code checks what the AI wrote before you see it. A check can miss things too, and this page says what.</p>

      <h2 className={H2}>Code does the sums. AI explains.</h2>
      <p className="mt-2 max-w-prose">Figures come from company accounts, and those about valuation also use a share price. When one has to be worked out, such as a margin or a growth rate, code does it, not AI. The AI chooses what to show you and explains it in words. It cannot put its own number on a chart.</p>

      <h2 className={H2}>What happens before you see an answer</h2>
      <Steps label="What happens before you see an answer" steps={[
        { title: 'Look up', text: 'The AI gets figures and passages from our records. It does not browse the web.' },
        { title: 'Write', text: 'It writes an answer and marks the source of each statement.' },
        { title: 'Check', text: 'Code compares the answer with those sources.' },
        { title: 'Correct', text: 'If something does not match, the AI gets one chance to correct it. Code checks again.' },
        { title: 'Leave out', text: 'What still does not match is removed, and the answer says so.' },
      ]} />
      <p className="mt-5 max-w-prose text-ink-soft">If nothing is left, you get the figures and passages without the AI’s words, and it does not use your allowance.</p>
      <p className="mt-3 max-w-prose text-ink-soft">This is what happens to the copilot’s answers. The short AI comments on what changed between two filings go through the code checks only. There is no correction and no second AI. A comment that fails is not shown.</p>

      <h2 className={H2}>What code checks</h2>
      <List items={CHECKED} />

      <h2 className={H2}>An example</h2>
      <p className="mt-2 mb-4 max-w-prose"><strong>This company and its figures are made up.</strong> Say our records show that the operating margin of {EXAMPLE.company}, the part of each sale left after running costs, was {EXAMPLE.figures.map((f) => `${f.value}% in FY${f.year}`).join(' and ')}. FY2026 is the year to March 2026. Here is what happens to four sentences an AI might write.</p>
      <Table stack caption="Four sentences and what the check does with them" hideCaption>
        <THead><Tr><Th>The AI writes</Th><Th>Result</Th><Th>Why</Th></Tr></THead>
        <TBody>
          {EXAMPLE.sentences.map((s) => <Tr key={s.text}><Th scope="row" className="align-top">{s.text}</Th><Td label="Result"><span className="font-semibold">{s.problem ? 'Refused' : 'Passes'}</span></Td><Td label="Why">{s.why}</Td></Tr>)}
        </TBody>
      </Table>

      <h2 className={H2}>When we do not have a figure</h2>
      <p className="mt-2 max-w-prose">You see “Not available”, with the reason when we know it. We do not estimate it. The answer lists what we could not find.</p>

      <h2 className={H2}>No advice, and no forecasts of ours</h2>
      <p className="mt-2 max-w-prose">We do not tell you to buy, sell or hold. If you ask, we say so and show evidence where we can. A what-if uses the numbers you choose and plain arithmetic. It shows your assumptions, not what we expect to happen.</p>

      <h2 className={H2}>What is not checked</h2>
      <p className="mt-2 max-w-prose">An answer that passed can still be wrong or incomplete.</p>
      <List items={NOT_CHECKED} />
      <p className="mt-6 max-w-prose border-l-4 border-marker pl-4"><strong>So open the sources.</strong> Each yellow mark in an answer shows the figure or passage behind it, with its date and, where there is one, a link to the original.</p>

      <p className="mt-10 text-ink-soft">For the formulas, see <Link href="/methodology" className={textLink}>Methodology</Link>. For mistakes we have found, see <Link href="/corrections" className={textLink}>Corrections</Link>.</p>
    </div>
  );
}
