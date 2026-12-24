'use client';
import { Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { iconButton } from '@/components/ui/styles';
import { PLAN_LIMITS, PLAN_SECTIONS, planIsOpen, type PlanMessage } from '@/contracts';
import { errorText } from '@/features/copilot/http';
import { useHydrated } from '@/components/shell/use-hydrated';
import { formatDateTime } from '@/lib/format';

export interface PlanCardProps {
  message: PlanMessage;
  /** Starts the work: send the question again with `plan: { id, steps }`. It may stream for minutes, so do not wait for the end. */
  onApprove: (steps: string[]) => void | Promise<void>;
  /** Puts the plan aside, for example with DELETE /api/copilot/plans/[id]. */
  onDismiss?: () => void | Promise<void>;
  /** The same work is running already, or something else is. */
  busy?: boolean;
  /** What starting uses up: "Uses 1 full report. You have 2 left." */
  cost?: string;
  headingLevel?: 2 | 3;
}

const Steps = ({ steps }: { steps: readonly string[] }) => <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-soft">{steps.map((s) => <li key={s}>{s}</li>)}</ol>;

/** The plan of a full report. Nothing is read and nothing is used up until the person starts it. */
export function PlanCard({ message: given, onApprove, onDismiss, busy, cost = 'Uses 1 full report.', headingLevel = 3 }: PlanCardProps) {
  const Heading = `h${headingLevel}` as const;
  const [aside, setAside] = useState(false);
  const message = aside && given.status === 'WAITING' ? { ...given, status: 'DISMISSED' as const } : given;
  // The clock of the server and of the browser differ, so the end date is judged once the page is awake.
  const hydrated = useHydrated();
  const open = hydrated ? planIsOpen(message) : message.status === 'WAITING';
  if (!open) {
    const title = message.status === 'APPROVED' ? 'The plan you approved' : message.status === 'DISMISSED' ? 'You put this plan aside' : 'This plan was not started in time';
    return (
      <details className="border-l-2 border-rule-strong pl-4">
        <summary className="min-h-11 cursor-pointer py-2 font-semibold sm:min-h-8">{title}</summary>
        <Steps steps={message.plan.steps} />
        {message.status === 'APPROVED' ? null : <p className="mt-2 text-sm text-ink-faint">Nothing was used up. Ask the question again to get a new plan.</p>}
      </details>
    );
  }
  return <OpenPlan message={message} onApprove={onApprove} onDismiss={onDismiss && (async () => { await onDismiss(); setAside(true); })} busy={busy} cost={cost} Heading={Heading} />;
}

function OpenPlan({ message, onApprove, onDismiss, busy, cost, Heading }: Omit<PlanCardProps, 'headingLevel'> & { Heading: 'h2' | 'h3' }) {
  const { plan } = message;
  const next = useRef(plan.steps.length);
  const [steps, setSteps] = useState(() => plan.steps.map((text, id) => ({ id, text })));
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState<'approve' | 'dismiss' | null>(null);
  const started = useRef(false);
  const list = useRef<HTMLOListElement>(null);
  const focus = (index: number) => requestAnimationFrame(() => { const boxes = list.current?.querySelectorAll('textarea'); boxes?.[Math.min(index, boxes.length - 1)]?.focus(); });
  const act = async (what: 'approve' | 'dismiss', work: () => void | Promise<void>) => {
    // Two quick presses must not send it twice. The server would refuse the second, but there is no need to ask.
    if (started.current) return;
    started.current = true;
    setPending(what); setProblem(null);
    try { await work(); } catch (e) { started.current = false; setProblem(errorText(e)); } finally { setPending(null); }
  };
  const approve = () => {
    const wanted = steps.map((s) => s.text.trim()).filter(Boolean);
    if (!wanted.length) { setProblem('Keep at least one step.'); return; }
    if (wanted.some((s) => s.length < 5)) { setProblem('One of the steps is too short to work with.'); return; }
    void act('approve', () => onApprove(wanted));
  };
  const button = `${iconButton} mt-0.5 shrink-0`;
  return (
    <section aria-label="Plan for your report" className="rounded-lg border border-rule-strong bg-surface p-4 sm:p-5">
      <Heading className="text-xl">Here is the plan. Change it if you like.</Heading>
      <p className="mt-1 text-sm text-ink-soft">Nothing has been looked up yet and nothing has been used up.{plan.companies.length ? ` About ${plan.companies.map((c) => c.name).join(', ')}.` : ''}</p>
      <ol ref={list} className="mt-4 space-y-2">
        {steps.map((s, i) => (
          <li key={s.id} className="flex items-start gap-2">
            <span aria-hidden className="tabular mt-2.5 w-5 shrink-0 text-right text-ink-faint">{i + 1}.</span>
            <Textarea rows={s.text.length > 70 ? 2 : 1} aria-label={`Step ${i + 1}`} maxLength={PLAN_LIMITS.stepChars} value={s.text} disabled={busy || pending !== null}
              onChange={(e) => setSteps((all) => all.map((x) => (x.id === s.id ? { ...x, text: e.target.value } : x)))} className="field-sizing-content min-h-11 resize-none sm:min-h-10" />
            <button type="button" aria-label={`Remove step ${i + 1}`} disabled={busy || pending !== null || steps.length === 1} className={`${button} disabled:opacity-40`} onClick={() => { setSteps((all) => all.filter((x) => x.id !== s.id)); focus(i); }}><X aria-hidden className="size-4" /></button>
          </li>
        ))}
      </ol>
      {steps.length < PLAN_LIMITS.maxSteps ? <Button variant="quiet" size="sm" className="mt-2" disabled={busy || pending !== null} onClick={() => { setSteps((all) => [...all, { id: next.current++, text: '' }]); focus(steps.length); }}><Plus aria-hidden className="size-4" />Add a step</Button> : <p className="mt-2 text-[13px] text-ink-faint">A plan has up to {PLAN_LIMITS.maxSteps} steps.</p>}
      <p className="mt-4 text-sm"><span className="font-semibold">On the board:</span> <span className="text-ink-soft">{plan.sections.map((s, i) => (i ? PLAN_SECTIONS[s].toLowerCase() : PLAN_SECTIONS[s])).join(', ')}</span></p>
      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-rule pt-4">
        <Button pending={pending === 'approve'} disabled={busy || pending !== null} onClick={approve}>Start the report</Button>
        {onDismiss ? <Button variant="quiet" pending={pending === 'dismiss'} disabled={busy || pending !== null} onClick={() => void act('dismiss', onDismiss)}>Not now</Button> : null}
        <p className="text-sm text-ink-soft">{cost} Takes a few minutes.</p>
      </div>
      {problem ? <p role="alert" className="mt-3 text-sm font-semibold text-down">{problem}</p> : null}
      <p className="mt-3 text-[13px] text-ink-faint">Waits until {formatDateTime(message.expiresAt)}.</p>
    </section>
  );
}
