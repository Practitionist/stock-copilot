'use client';
import type { ReactNode, RefObject } from 'react';
import { Button, LinkButton } from '@/components/ui/button';
import dynamic from 'next/dynamic';
import { retiredGuide, type AskInput, type AskState, type Problem } from './ask-state';
import { request } from './http';
import { NO_CONSENT } from '@/server/ai/policy/notes';
import { AnswerMessageView } from './message';
import { ProgressSteps } from './progress';

/** Only full reports have a plan. */
const PlanCard = dynamic(() => import('@/features/boards/plan/plan-card').then((m) => m.PlanCard));

export interface ThreadProps {
  state: Pick<AskState, 'items' | 'running' | 'failed'>;
  /** A question is being answered elsewhere, for example in another tab. */
  waiting: boolean;
  plainWords: boolean;
  /** AI answers are switched on, perhaps after some of these answers. */
  aiOn: boolean;
  /** Set on the newest question, so that it can be brought to the top. */
  latest: RefObject<HTMLDivElement | null>;
  /** Drawn after an answer about companies we hold no accounts of. */
  offer: (uncovered: readonly { id: string; name: string }[], unlisted?: readonly string[]) => ReactNode;
  onPick: (question: string) => void;
  onSend: (input: AskInput) => void;
  onShow: ((change: string) => void) | null;
  /** What starting a planned report uses up. */
  reportCost: string | null;
}

/** Questions and answers in order. */
export function Thread({ state: { items, running, failed }, waiting, plainWords, aiOn, latest, offer, onPick, onSend, onShow, reportCost }: ThreadProps) {
  return (
    <ol className="mx-auto max-w-2xl space-y-5 px-4 py-5 text-[0.9375rem] leading-relaxed">
      {items.map((item, i) => {
        const c = item.content;
        const last = i === items.length - 1;
        if (c.type === 'question') {
          return (
            <li key={item.key} className="flex justify-end not-first:pt-4">
              <div ref={last || (i === items.length - 2) ? latest : undefined} className="max-w-[88%] scroll-mt-4 rounded-lg rounded-br-sm bg-sunken px-3.5 py-2">
                <h2 className="font-sans text-[0.9375rem] leading-relaxed font-normal tracking-normal text-pretty break-words whitespace-pre-wrap"><span className="sr-only">You asked: </span>{c.text}</h2>
                {c.depth === 'deep' || c.guide ? <p className="text-[13px] text-ink-faint">{[c.depth === 'deep' ? 'Full report' : null, c.guide ? `Guide: ${c.guide}` : null].filter(Boolean).join(' · ')}</p> : null}
              </div>
            </li>
          );
        }
        if (c.type === 'plan') {
          const planned = items.slice(0, i).findLast((x) => x.content.type === 'question')?.content;
          return (
            <li key={item.key}>
              <PlanCard message={c} busy={running !== null} cost={reportCost ? `${reportCost}.` : undefined}
                // The server takes the question and the companies from the plan itself.
                onApprove={(steps) => onSend({ question: planned?.type === 'question' ? planned.text : 'Start the report', depth: 'deep', instrumentIds: [], includePortfolio: false, plan: { id: c.planId, steps } })}
                onDismiss={async () => { await request(`/api/copilot/plans/${encodeURIComponent(c.planId)}`, { method: 'DELETE' }); }} />
            </li>
          );
        }
        const before = items[i - 1]?.content;
        const asked = before?.type === 'question' ? before : undefined;
        return (
          <li key={item.key}>
            {c.type === 'answer'
              ? <AnswerMessageView message={c} question={asked?.text} depth={asked?.depth} plainWords={plainWords} onFollowUp={onPick} steps={item.steps} onShow={onShow} onAgain={aiOn && !running && last && asked && c.answer.gaps.some((g) => g.startsWith(NO_CONSENT)) ? () => onPick(asked.text) : undefined} offer={c.uncovered?.length || c.unlisted?.length ? offer(c.uncovered ?? [], c.unlisted) : null} />
              : <ProblemNote problem={{ code: 'STOPPED', message: c.message }} onRetry={last && !running && asked ? () => onPick(asked.text) : undefined} />}
          </li>
        );
      })}
      {running ? <li><ProgressSteps steps={running.steps} reconnecting={running.reconnecting} deep={running.input.depth === 'deep'} /></li> : null}
      {waiting ? <li><ProgressSteps steps={['Still working on this answer']} reconnecting={false} deep={false} /></li> : null}
      {failed ? <li><ProblemNote problem={failed.problem} retry={retiredGuide(failed) ? 'Ask without the guide' : undefined} onRetry={() => onSend(retiredGuide(failed) ? { ...failed.input, lensSlug: undefined } : failed.input)} /></li> : null}
    </ol>
  );
}

function ProblemNote({ problem, onRetry, retry = 'Ask again' }: { problem: Problem; onRetry?: () => void; retry?: string }) {
  const link = problem.code === 'UNAUTHENTICATED' ? { href: '/login?callbackUrl=/ask', text: 'Sign in' } : problem.code === 'ALLOWANCE_EXHAUSTED' ? { href: '/billing', text: 'See plans and top-ups' } : null;
  return (
    <div role={problem.code === 'STOPPED' ? undefined : 'alert'} className="flex flex-wrap items-center gap-3 rounded-lg border border-rule px-3 py-2">
      <p className="min-w-0 flex-1 basis-48">{problem.message}</p>
      {link ? <LinkButton href={link.href} variant="secondary" size="sm">{link.text}</LinkButton> : onRetry ? <Button variant="secondary" size="sm" onClick={onRetry}>{retry}</Button> : null}
    </div>
  );
}
