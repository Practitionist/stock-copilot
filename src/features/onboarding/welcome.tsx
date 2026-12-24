'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import { Button, buttonClasses } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/radio-group';
import { textLink } from '@/components/ui/styles';
import { EXAMPLES } from '@/features/copilot/examples';
import { errorText, request } from '@/features/copilot/http';
import { QUESTION_MAX } from '@/features/landing/questions';
import { askFirst } from './first-question';

type Market = 'IN' | 'US';
export interface WelcomeProps {
  step: 1 | 2;
  termsAccepted: boolean;
  aiConsent: boolean;
  emailUpdates: boolean;
  preferences: { market: Market; explainLevel: 'PLAIN' | 'DETAILED' };
  /** Where the person was heading before we asked them to set up. */
  next: string | null;
  /** The question they typed on the front page. It is asked at the end of the second step. */
  question: string | null;
  /** AI answers work on this site today. */
  aiReady: boolean;
  canUpload: boolean;
}
/** A full load on purpose: the frame around the page changes once setting up is over. */
const START = '/ask';
const US_EXAMPLES = [
  { question: 'Compare the margins of Apple and Microsoft', shows: 'Two companies on one chart' },
  { question: 'Where does the money go at Costco?', shows: 'From sales to profit, step by step' },
  { question: 'How has Microsoft’s debt changed?', shows: 'Borrowing, year by year' },
];

/** Two short steps: the market with the agreements, then a first question. A full load follows, because the frame around the page changes. */
export function Welcome(props: WelcomeProps) {
  const { question: carried, next, termsAccepted } = props;
  const [step, setStep] = useState(props.step);
  const [ai, setAi] = useState(props.aiConsent);
  const [market, setMarket] = useState<Market>(props.preferences.market);
  const [question, setQuestion] = useState(carried ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const moved = useRef(false);
  // Before the page is ready the browser would send the form itself and lose where the person was going.
  const ready = useHydrated();
  // What the server sent can be ticked and typed into before it is ready.
  const early = useEarlyInput<HTMLDivElement>();
  /** Someone on the way to another page goes there after the first step. */
  const elsewhere = next !== null && carried === null;

  // A screen reader hears that the screen changed.
  useEffect(() => { if (moved.current) heading.current?.focus(); }, [step]);

  async function run(work: () => Promise<void>) {
    setPending(true);
    setError(null);
    try { await work(); } catch (e) { setError(errorText(e)); setPending(false); }
  }
  const agree = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await request('/api/account/onboarding', { body: { market, explainLevel: props.preferences.explainLevel, acceptTerms: true, aiProcessing: ai, emailUpdates: props.emailUpdates } });
      if (elsewhere) return window.location.assign(next);
      moved.current = true;
      setStep(2);
      setPending(false);
    });
  };
  const ask = (event: FormEvent) => {
    event.preventDefault();
    const wanted = question.trim();
    // Stays pending: the next page is on its way.
    if (wanted) void run(async () => window.location.assign(await askFirst(wanted)));
  };
  const examples = market === 'US' ? US_EXAMPLES : EXAMPLES;

  return (
    <>
      {elsewhere ? null : <p className="tabular text-sm text-ink-soft">Step {step} of 2</p>}
      <h1 ref={heading} tabIndex={-1} className="mt-1 text-3xl outline-none">{step === 1 ? 'Before you start' : carried ? 'Your question is ready' : 'Ask your first question'}</h1>
      {error ? <p role="alert" className="mt-4 border-l-2 border-down pl-3 text-down">{error}</p> : null}
      <div ref={early}>
        {step === 1 ? (
          <form onSubmit={agree} className="mt-4 space-y-6">
            {carried ? <p className="rounded-lg bg-sunken px-4 py-3"><span className="block text-sm text-ink-soft">We kept your question</span>{carried}</p> : null}
            <RadioGroup name="market" legend="Which companies do you follow most?" value={market} onValueChange={(v) => setMarket(v === 'US' ? 'US' : 'IN')}
              options={[{ value: 'IN', label: 'Indian', description: 'A few big names today. You can add the annual report of any other.' }, { value: 'US', label: 'American', description: 'Figures come from the reports companies file with the SEC, the US regulator.' }]} />
            <div className="space-y-2 border-t border-rule pt-5">
              <Checkbox
                required name="understand"
                label={termsAccepted ? 'I understand this is a research tool, not investment advice.'
                  : <>I understand this is a research tool, not investment advice. I accept the <Link href="/legal/terms" target="_blank" className={textLink}>terms</Link> and have read the <Link href="/legal/privacy" target="_blank" className={textLink}>privacy notice</Link>.</>}
              />
              <Checkbox
                name="ai" checked={ai} onChange={(e) => setAi(e.target.checked)}
                label="Use AI to write my answers (optional)"
                description="Sends your questions, and documents you ask about, to AI model providers. Without it you still get boards, figures and passages from filings. You can change this any time."
              />
            </div>
            <Button type="submit" size="lg" pending={pending} disabled={!ready}>Continue</Button>
          </form>
        ) : (
          <form onSubmit={ask} className="mt-3 space-y-5">
            <p className="text-ink-soft">{ai && props.aiReady ? 'You get a short answer and a board of charts. This uses one question from your free allowance.' : 'You get a board of charts and the figures behind it. This uses none of your allowance.'}</p>
            <Field label="Your question">
              <Textarea ref={box} name="question" required rows={3} maxLength={Math.max(QUESTION_MAX, question.length)} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="For example: how much debt does Wipro have?" className="text-lg" />
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" size="lg" pending={pending} disabled={!ready || !question.trim()}>Ask</Button>
              <a href={START} className={buttonClasses('quiet')}>Skip for now</a>
            </div>
            {carried ? null : (
              <div>
                <h2 className="text-sm text-ink-soft">Or start with one of these</h2>
                <ul className="mt-1 divide-y divide-rule border-y border-rule">
                  {examples.map((e) => <li key={e.question}><button type="button" onClick={() => { setQuestion(e.question); box.current?.focus(); }} className="group flex min-h-12 w-full flex-wrap items-center justify-between gap-x-6 py-2 text-left"><span className="group-hover:text-pen group-hover:underline">{e.question}</span><span className="text-sm text-ink-faint">{e.shows}</span></button></li>)}
                </ul>
              </div>
            )}
            {props.canUpload ? <p className="text-sm text-ink-soft">Is your company not here yet? <a href="/documents" className={textLink}>Add its annual report</a> and work with the figures in it.</p> : null}
          </form>
        )}
      </div>
    </>
  );
}
