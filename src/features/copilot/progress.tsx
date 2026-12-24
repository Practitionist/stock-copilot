import { Check, ChevronRight } from 'lucide-react';
import { plural } from '@/lib/plural';
import { cn } from '@/lib/utils';

const LINE = 'flex items-start gap-2 text-sm leading-5';
const Tick = () => <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-pen" />;

/** What the copilot is doing, one plain line per step, ticked when it is done. Announcements are made by the screen, not here. */
export function ProgressSteps({ steps, reconnecting, deep }: { steps: readonly string[]; reconnecting: boolean; deep: boolean }) {
  const lines = steps.length ? steps : ['Reading your question'];
  return (
    <div>
      <ol className="space-y-1.5 text-ink-soft">
        {lines.map((label, i) => {
          const current = i === lines.length - 1;
          return (
            <li key={`${i}-${label}`} aria-current={current ? 'step' : undefined} className={cn(LINE, current && 'text-ink')}>
              {current ? <span aria-hidden className="mt-0.5 size-4 shrink-0 rounded-full border-2 border-pen border-r-transparent motion-safe:animate-spin" /> : <Tick />}{label}
            </li>
          );
        })}
      </ol>
      {reconnecting ? <p className="mt-2 text-sm text-warn">The connection dropped. Reconnecting.</p>
        : <p className="mt-2 text-[13px] text-ink-faint">{deep ? 'A full report can take a few minutes. You can leave this page and come back to it from Boards.' : 'Nothing is shown until every number has been checked.'}</p>}
    </div>
  );
}

/** The same steps once the answer is there: one line that opens. */
export function DoneSteps({ steps }: { steps: readonly string[] }) {
  if (!steps.length) return null;
  return (
    <details className="group mb-2 text-sm text-ink-soft">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md hover:text-ink sm:min-h-7 [&::-webkit-details-marker]:hidden"><Tick />{plural(steps.length, 'step')} done<ChevronRight aria-hidden className="size-3.5 transition-transform group-open:rotate-90" /></summary>
      <ol className="mt-1 space-y-1">{steps.map((s, i) => <li key={`${i}-${s}`} className={LINE}><Tick />{s}</li>)}</ol>
    </details>
  );
}
