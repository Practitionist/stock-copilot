'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { Button, LinkButton } from '@/components/ui/button';
import type { AllowanceView, CompanyView, InstrumentRef } from '@/contracts';
import { PlanCard } from '@/features/boards/plan/plan-card';
import { costText, type Depth } from './allowance';
import type { AskInput, Problem, ThreadItem } from './ask-state';
import { Composer } from './composer';
import { ConversationList, type ConversationRow } from './conversation-list';
import { errorText, request } from './http';
import { AnswerMessageView, FollowUps } from './message';
import { ProgressSteps } from './progress';
import { suggestQuestions } from './suggestions';
import { useAsk } from './use-ask';
import { useKeyboardInset } from './use-keyboard-inset';

export interface AskScreenProps {
  conversation: { id: string; title: string; items: ThreadItem[]; /** A question is being answered elsewhere, for example in another tab. */ waiting: boolean } | null;
  companies: InstrumentRef[];
  suggestions: string[];
  question: string;
  allowance: AllowanceView | null;
  ai: { configured: boolean; reason: string | null };
  aiConsent: boolean;
  hasPortfolio: boolean;
  /** Companies this person has uploaded a readable document for. */
  uploadedFor: string[];
  /** The person asked for terms to be explained the first time. */
  plainWords: boolean;
  recent?: ConversationRow[];
}

export function AskScreen(props: AskScreenProps) {
  const router = useRouter();
  const [question, setQuestion] = useState(props.question);
  const [companies, setCompanies] = useState(props.companies);
  const [depth, setDepth] = useState<Depth>('quick');
  const [usePortfolio, setUsePortfolio] = useState(false);
  const [allowance, setAllowance] = useState(props.allowance);
  const [aiConsent, setAiConsent] = useState(props.aiConsent);
  const [announcement, setAnnouncement] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardInset();

  const { state, ask, stop } = useAsk({ items: props.conversation?.items ?? [], conversationId: props.conversation?.id ?? null }, (event) => {
    setAnnouncement(event.message.type === 'answer' ? `Answer ready. ${event.message.answer.headline}` : event.message.type === 'plan' ? 'A plan for your report is ready. Look at it and start it when you like.' : event.message.type === 'error' ? event.message.message : '');
    if ('charged' in event.message && event.message.charged) request<AllowanceView>('/api/billing/allowance').then(setAllowance).catch(() => undefined);
  });
  const { items, running, failed, conversationId } = state;
  const started = items.length > 0;
  const factsOnly = !props.ai.configured || !aiConsent;

  // Give the conversation its own address without leaving the page, so a reload or a shared tab finds it.
  useEffect(() => {
    if (conversationId && !props.conversation) window.history.replaceState(null, '', `/ask/${conversationId}`);
  }, [conversationId, props.conversation]);
  const step = running?.steps.at(-1);
  const lastItem = items.at(-1)?.key;
  useEffect(() => { if (running) latest.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [running !== null, lastItem]); // eslint-disable-line react-hooks/exhaustive-deps
  // An answer is being written in another tab: look again until it is there.
  const waiting = props.conversation?.waiting === true && !running && items.at(-1)?.content.type === 'question';
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [waiting, router]);

  const send = useCallback((q: AskInput) => {
    setAnnouncement('Working on your answer.');
    setQuestion('');
    void ask(q);
  }, [ask]);
  const submit = () => send({ question: question.trim(), depth: factsOnly ? 'quick' : depth, instrumentIds: companies.map((c) => c.id), includePortfolio: usePortfolio && !factsOnly });
  const pick = (q: string) => { setQuestion(q); input.current?.focus(); };
  const thesisHref = (runId: string | null) => (companies[0] ? `/theses/new?company=${encodeURIComponent(companies[0].id)}${runId ? `&run=${encodeURIComponent(runId)}` : ''}` : null);

  const composer = (
    <Composer
      compact={started} question={question} onQuestion={setQuestion} companies={companies} onCompanies={setCompanies} depth={depth} onDepth={setDepth} usePortfolio={usePortfolio} onUsePortfolio={setUsePortfolio}
      hasPortfolio={props.hasPortfolio} allowance={allowance} factsOnly={factsOnly} running={running !== null} onAsk={submit} onStop={() => { stop(); setAnnouncement('Stopped.'); input.current?.focus(); }} inputRef={input}
    />
  );
  return (
    <div className="max-w-3xl">
      <p className="sr-only" role="status" aria-live="polite">{running ? step ?? announcement : announcement}</p>
      {started ? (
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-rule pb-3">
          <h1 className="min-w-0 truncate text-xl">{props.conversation?.title ?? firstQuestion(items)}</h1>
          <a href={NEW_QUESTION} className="inline-flex min-h-11 shrink-0 items-center font-semibold text-pen hover:underline">New question</a>
        </div>
      ) : <PageHeader title="Ask about a company" description="Every number in an answer is checked against its source before you see it." />}
      {started ? null : <AiNote ai={props.ai} consent={aiConsent} onConsent={() => setAiConsent(true)} />}

      {started ? (
        <ol className="space-y-8 pb-8">
          {items.map((item, i) => {
            const c = item.content;
            const last = i === items.length - 1;
            if (c.type === 'question') {
              return (
                <li key={item.key} className="scroll-mt-20">
                  <div ref={last ? latest : undefined} className="scroll-mt-20" />
                  <p className="text-[13px] text-ink-faint">You asked{c.depth === 'deep' ? ' for a deep memo' : ''}</p>
                  <h2 className="font-sans text-lg font-semibold break-words whitespace-pre-wrap">{c.text}</h2>
                </li>
              );
            }
            if (c.type === 'plan') {
              const planned = items.slice(0, i).findLast((x) => x.content.type === 'question')?.content;
              return (
                <li key={item.key} className="-mt-4">
                  <PlanCard message={c} busy={running !== null} cost={allowance ? `${costText(allowance, 'deep')}.` : undefined}
                    onApprove={(steps) => send({ question: planned?.type === 'question' ? planned.text : 'Start the report', depth: 'deep', instrumentIds: [], includePortfolio: false, plan: { id: c.planId, steps } })}
                    onDismiss={async () => { await request(`/api/copilot/plans/${encodeURIComponent(c.planId)}`, { method: 'DELETE' }); }} />
                </li>
              );
            }
            const before = items[i - 1]?.content;
            const asked = before?.type === 'question' ? before : undefined;
            return (
              <li key={item.key} className="-mt-4">
                {c.type === 'answer'
                  ? <AnswerMessageView message={c} question={asked?.text} depth={asked?.depth} thesisHref={thesisHref(item.runId)} plainWords={props.plainWords} onFollowUp={pick} />
                  : <ProblemNote problem={{ code: 'STOPPED', message: c.message }} onRetry={last && !running && asked ? () => pick(asked.text) : undefined} />}
              </li>
            );
          })}
          {running ? <li className="-mt-4"><ProgressSteps steps={running.steps} reconnecting={running.reconnecting} deep={running.input.depth === 'deep'} /></li> : null}
          {waiting ? <li className="-mt-4"><ProgressSteps steps={['Still working on this answer']} reconnecting={false} deep={false} /></li> : null}
          {failed ? <li className="-mt-4"><ProblemNote problem={failed.problem} onRetry={() => send(failed.input)} /></li> : null}
        </ol>
      ) : null}

      {started ? (
        <div style={{ bottom: keyboard || undefined }} className="max-sm:max-h-[70dvh] max-sm:overflow-y-auto sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 border-t border-rule-strong bg-paper px-4 pt-3 sm:mx-0 sm:px-0 lg:bottom-0 lg:pb-2 short:static">{composer}</div>
      ) : (
        <div className="space-y-8">
          {composer}
          <Suggestions company={companies[0] ?? null} uploaded={companies[0] !== undefined && props.uploadedFor.includes(companies[0].id)} initial={props.companies[0]?.id === companies[0]?.id ? props.suggestions : null} onPick={pick} />
          {props.recent ? <ConversationList conversations={props.recent} /> : null}
        </div>
      )}
    </div>
  );
}
/** A plain link on purpose: a full load clears the state of this conversation. */
const NEW_QUESTION = '/ask';
const firstQuestion = (items: ThreadItem[]) => { const c = items[0]?.content; return c?.type === 'question' ? c.text : 'Conversation'; };

function ProblemNote({ problem, onRetry }: { problem: Problem; onRetry?: () => void }) {
  const link = problem.code === 'UNAUTHENTICATED' ? { href: '/login?callbackUrl=/ask', text: 'Sign in' } : problem.code === 'ALLOWANCE_EXHAUSTED' ? { href: '/billing', text: 'See plans and top-ups' } : null;
  return (
    <div role={problem.code === 'STOPPED' ? undefined : 'alert'} className="flex flex-wrap items-center gap-3 border-l-2 border-rule-strong pl-3">
      <p className="min-w-0 flex-1 basis-64">{problem.message}</p>
      {link ? <LinkButton href={link.href} variant="secondary" size="sm">{link.text}</LinkButton> : onRetry ? <Button variant="secondary" size="sm" onClick={onRetry}>Ask again</Button> : null}
    </div>
  );
}

/** Says up front when answers will be figures and passages only, and why. */
function AiNote({ ai, consent, onConsent }: { ai: AskScreenProps['ai']; consent: boolean; onConsent: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!ai.configured) return <p className="mb-6 border-l-2 border-rule-strong pl-3 text-ink-soft">{ai.reason ?? 'AI answers are not available.'} You will get reported figures and filing passages with their sources, and it will not use your allowance.</p>;
  if (consent) return null;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 border-l-2 border-rule-strong pl-3">
      <p className="min-w-0 flex-1 basis-72 text-ink-soft">AI writing is off because you have not agreed to it. You will get reported figures and filing passages, and it will not use your allowance. If you turn it on, your questions and the documents you ask about are sent to AI model providers.</p>
      <Button variant="secondary" size="sm" pending={pending} onClick={async () => {
        setPending(true);
        try { await request('/api/privacy/consents', { body: { purpose: 'AI_PROCESSING', granted: true } }); onConsent(); } catch (e) { setError(errorText(e)); } finally { setPending(false); }
      }}>Turn on AI answers</Button>
      {error ? <p role="alert" className="w-full text-sm text-down">{error}</p> : null}
    </div>
  );
}

const UPLOAD_QUESTIONS = ['What does the report say about the main risks?', 'What does management say about the year ahead?', 'What does it say about debt and borrowing?'];
/** Questions raised by the chosen company's own figures. `initial` was worked out on the server. */
function Suggestions({ company, uploaded, initial, onPick }: { company: InstrumentRef | null; uploaded: boolean; initial: string[] | null; onPick: (q: string) => void }) {
  const [loaded, setLoaded] = useState<{ id: string; items: string[] } | null>(null);
  const id = company?.id ?? null;
  useEffect(() => {
    if (!id || initial) return;
    const abort = new AbortController();
    request<CompanyView>(`/api/companies/${encodeURIComponent(id)}`, { signal: abort.signal }).then((view) => setLoaded({ id, items: suggestQuestions(view) })).catch(() => { if (!abort.signal.aborted) setLoaded({ id, items: [] }); });
    return () => abort.abort();
  }, [id, initial]);
  if (!company) return null;
  if (!company.coverage && uploaded) return <FollowUps title="From the document you uploaded" headingLevel={2} items={UPLOAD_QUESTIONS} onPick={onPick} />;
  if (!company.coverage) {
    return (
      <div className="border-l-2 border-dashed border-rule-strong pl-3">
        <p>We do not hold figures for {company.name} yet. Upload its annual report and we can answer from that.</p>
        <LinkButton href={`/documents?company=${encodeURIComponent(company.id)}`} variant="secondary" size="sm" className="mt-2">Upload a report</LinkButton>
      </div>
    );
  }
  const items = initial ?? (loaded?.id === id ? loaded.items : null);
  if (!items) return <p role="status" className="text-ink-soft">Looking at {company.name}&rsquo;s figures</p>;
  return <FollowUps title={`Questions ${company.name}’s figures raise`} headingLevel={2} items={items} onPick={onPick} />;
}
