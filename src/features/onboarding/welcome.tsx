'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type RefObject } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import { Button, buttonClasses } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup } from '@/components/ui/radio-group';
import { textLink } from '@/components/ui/styles';
import type { InstrumentRef } from '@/contracts';
import { errorText, request } from '@/features/copilot/http';
import { followCompanyAction } from '@/features/watchlists/actions';

export interface WelcomeProps {
  step: 1 | 2 | 3;
  termsAccepted: boolean;
  aiConsent: boolean;
  emailUpdates: boolean;
  preferences: { market: 'IN' | 'US'; explainLevel: 'PLAIN' | 'DETAILED' };
  starters: { IN: InstrumentRef[]; US: InstrumentRef[] };
  /** Where the person was heading before we asked them to set up. */
  next: string | null;
  /** Picked earlier in step 3, so a reload keeps it. */
  company: InstrumentRef | null;
  canUpload: boolean;
}
/** A full load on purpose: the frame around the page changes once setting up is over. */
const START = '/ask';
const TITLES = { 1: 'Before you start', 2: 'Make it fit you', 3: 'Add a company you own or follow' } as const;

export function Welcome(props: WelcomeProps) {
  const [step, setStep] = useState(props.step);
  const [ai, setAi] = useState(props.aiConsent);
  const [market, setMarket] = useState(props.preferences.market);
  const [level, setLevel] = useState(props.preferences.explainLevel);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [company, setCompany] = useState(props.company);
  const [adding, setAdding] = useState<Adding>({ state: 'done' });
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  // Before the page is ready the browser would send the form itself and lose where the person was going.
  const ready = useHydrated();
  // The first screen sent by the server can be ticked before it is ready.
  const early = useEarlyInput<HTMLDivElement>();

  // Keep the step in the address so a reload carries on, and tell screen readers the screen changed.
  useEffect(() => {
    if (!moved.current) return;
    const url = new URL(window.location.href);
    url.searchParams.set('step', String(step));
    if (company) url.searchParams.set('company', company.id); else url.searchParams.delete('company');
    window.history.replaceState(null, '', url);
    heading.current?.focus();
  }, [step, company]);
  const go = (to: 1 | 2 | 3) => { moved.current = true; setError(null); setStep(to); };

  /** Moves on at once and says so. The watchlist request runs behind it, and says if it failed. */
  const choose = (picked: InstrumentRef | null) => {
    moved.current = true;
    setCompany(picked);
    if (!picked) return;
    setAdding({ state: 'saving' });
    saving.current = followCompanyAction(picked.id).then((r) => setAdding(r.ok ? { state: 'done' } : { state: 'failed', message: r.error }), () => setAdding({ state: 'failed', message: 'We could not reach the server.' }));
  };

  async function run(work: () => Promise<void>) {
    setPending(true);
    setError(null);
    try { await work(); } catch (e) { setError(errorText(e)); } finally { setPending(false); }
  }
  const saveConsents = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const changes = [
        ...(props.termsAccepted ? [] : [{ purpose: 'ACCOUNT', granted: true }, { purpose: 'RESEARCH_TERMS', granted: true }]),
        ...(ai === props.aiConsent ? [] : [{ purpose: 'AI_PROCESSING', granted: ai }]),
      ];
      if (changes.length > 0) await request('/api/privacy/consents', { body: { changes } });
      go(2);
    });
  };
  const finish = (choice: { market: 'IN' | 'US'; explainLevel: 'PLAIN' | 'DETAILED' }) => void run(async () => {
    await request('/api/account/onboarding', { body: { ...choice, acceptTerms: true, aiProcessing: ai, emailUpdates: props.emailUpdates } });
    if (props.next) return window.location.assign(props.next);
    go(3);
  });

  return (
    <>
      <p className="tabular text-sm text-ink-soft">Step {step} of {props.next ? 2 : 3}</p>
      <h1 ref={heading} tabIndex={-1} className="mt-1 text-3xl outline-none">{step === 3 && company ? `${company.name} is your first company` : TITLES[step]}</h1>
      {error ? <p role="alert" className="mt-4 border-l-2 border-down pl-3 text-down">{error}</p> : null}

      <div ref={early}>
      {step === 1 ? (
        <form onSubmit={saveConsents} className="mt-4 space-y-6">
          <ul className="divide-y divide-rule border-y border-rule text-ink-soft">
            <li className="py-3"><strong className="text-ink">You decide.</strong> We show evidence and never tell you to buy, sell or hold.</li>
            <li className="py-3"><strong className="text-ink">Sources are one tap away.</strong> When we do not have a figure, we say so.</li>
          </ul>
          <Checkbox
            required name="understand"
            label={props.termsAccepted ? 'I understand this is a research tool, not investment advice.'
              : <>I understand this is a research tool, not investment advice. I accept the <Link href="/legal/terms" target="_blank" className={textLink}>terms</Link> and have read the <Link href="/legal/privacy" target="_blank" className={textLink}>privacy notice</Link>.</>}
          />
          <Checkbox
            name="ai" checked={ai} onChange={(e) => setAi(e.target.checked)}
            label="Use AI to write my answers (optional)"
            description="Your questions, and documents you ask about, are sent to AI model providers. Without this you still get reported figures and filing passages, but no written answers. You can change it any time in the privacy centre."
          />
          <Button type="submit" size="lg" pending={pending} disabled={!ready}>Continue</Button>
        </form>
      ) : null}

      {step === 2 ? (
        <form className="mt-4 space-y-6" onSubmit={(e) => { e.preventDefault(); finish({ market, explainLevel: level }); }}>
          <RadioGroup name="market" legend="Which market do you follow most?" value={market} onValueChange={(v) => setMarket(v === 'US' ? 'US' : 'IN')}
            options={[{ value: 'IN', label: 'India', description: props.starters.IN.some((c) => c.country === 'IN') ? 'NSE and BSE companies.' : 'We do not have licensed figures yet. You can write down your reasons and track them in words.' }, { value: 'US', label: 'United States', description: 'Figures and filings come from the SEC.' }]} />
          <RadioGroup name="level" legend="How should we explain things?" value={level} onValueChange={(v) => setLevel(v === 'DETAILED' ? 'DETAILED' : 'PLAIN')}
            options={[{ value: 'PLAIN', label: 'In plain words', description: 'Every term is explained the first time.' }, { value: 'DETAILED', label: 'With more detail', description: 'You are comfortable with ratios and accounting terms.' }]} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="lg" pending={pending} disabled={!ready}>Continue</Button>
            <Button variant="quiet" disabled={pending} onClick={() => finish(props.preferences)}>Skip this</Button>
          </div>
        </form>
      ) : null}

      </div>

      {step === 3 && company ? <Picked company={company} adding={adding} after={saving} canUpload={props.canUpload} starters={props.starters[market].filter((s) => s.coverage && s.id !== company.id)} onChoose={choose} /> : null}
      {step === 3 && !company ? <FirstCompany starters={props.starters[market]} market={market} onChoose={choose} /> : null}
    </>
  );
}

/**
 * Links here leave the setup frame, so they load the page in full instead of keeping the current layout.
 * A quick click waits up to two seconds for the watchlist request. Once sent, the server finishes it either way.
 */
function Leave({ href, primary, after, children }: { href: string; primary?: boolean; after: RefObject<Promise<unknown>>; children: string }) {
  const wait = async (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    await Promise.race([after.current, new Promise((r) => setTimeout(r, 2000))]);
    window.location.assign(href);
  };
  return <a href={href} onClick={wait} className={buttonClasses(primary ? 'primary' : 'secondary', 'lg')}>{children}</a>;
}

type Adding = { state: 'saving' | 'done' } | { state: 'failed'; message: string };
type Choose = (company: InstrumentRef | null) => void;

/** What to do next with the company, by what works for it today. */
function Picked({ company, adding, after, canUpload, starters, onChoose }: { company: InstrumentRef; adding: Adding; after: RefObject<Promise<unknown>>; canUpload: boolean; starters: InstrumentRef[]; onChoose: Choose }) {
  const id = encodeURIComponent(company.id);
  return (
    <div className="mt-4 space-y-5">
      <p role="status" className="border-y border-rule py-3">
        {adding.state === 'failed' ? <span className="text-down">It is not on your watchlist: {adding.message} You can add it later from its page.</span>
          : adding.state === 'saving' ? <span className="text-ink-soft">Adding {company.exchange} {company.symbol} to your watchlist…</span>
          : <><strong>On your watchlist.</strong> <span className="text-ink-soft">{company.exchange} {company.symbol}</span></>}
      </p>
      {company.coverage ? <p className="text-ink-soft">We hold its reported figures, so the reasons you write can be checked against them. What would you like to do first?</p> : (
        <div className="space-y-2 text-ink-soft">
          <p>We do not have figures for {company.name} yet. {company.country === 'IN' ? 'Showing them for Indian companies needs a data licence we do not have yet.' : 'We have not loaded its filings yet.'} We would rather say so than show a guess.</p>
          <p>This works today: write down in your own words why you own it, and we keep your reasons with their dates{canUpload ? '. You can also upload its annual report and ask about that' : ''}.</p>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Leave primary after={after} href={`/theses/new?company=${id}`}>{company.coverage ? 'Write your first reason' : 'Write why I own it'}</Leave>
        {company.coverage ? <Leave after={after} href={`/ask?company=${id}`}>Ask your first question</Leave> : canUpload ? <Leave after={after} href={`/documents?company=${id}`}>Upload its annual report</Leave> : null}
      </div>
      {!company.coverage && starters.length > 0 ? <Starters title="Or see how checks work with a company we have figures for" starters={starters} onChoose={onChoose} /> : null}
      <Button variant="quiet" onClick={() => onChoose(null)}>Choose another company</Button>
    </div>
  );
}

function Starters({ title, starters, onChoose }: { title: string; starters: InstrumentRef[]; onChoose: Choose }) {
  return (
    <div>
      <h2 className="text-lg">{title}</h2>
      <ul className="mt-2 divide-y divide-rule border-y border-rule">
        {starters.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onChoose(s)} className="flex min-h-11 w-full items-baseline justify-between gap-3 py-2 text-left hover:bg-sunken">
              <span className="font-semibold text-pen">{s.name}</span><span className="shrink-0 text-[13px] text-ink-faint">{s.exchange} {s.symbol}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FirstCompany({ starters, market, onChoose }: { starters: InstrumentRef[]; market: 'IN' | 'US'; onChoose: Choose }) {
  return (
    <div className="mt-4 space-y-6">
      <p className="text-ink-soft">One is enough to start. You can add more later.</p>
      <CompanySearch hideLabel={false} label="Company name or symbol" placeholder={market === 'IN' ? 'For example, Titan' : 'For example, Apple'} onSelect={onChoose} />
      {starters.length > 0 ? <Starters title="Or start with one we hold figures for" starters={starters} onChoose={onChoose} /> : null}
      <a href={START} className={buttonClasses('quiet')}>Skip for now</a>
    </div>
  );
}
