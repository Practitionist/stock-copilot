import { cn } from '@/lib/utils';

/** What the copilot is doing, one plain line per step. Announcements are made by the screen, not here. */
export function ProgressSteps({ steps, reconnecting, deep }: { steps: readonly string[]; reconnecting: boolean; deep: boolean }) {
  const lines = steps.length ? steps : ['Reading your question'];
  return (
    <div className="border-l-2 border-rule-strong pl-4">
      <ol className="space-y-1 text-ink-soft">
        {lines.map((label, i) => {
          const current = i === lines.length - 1;
          return (
            <li key={`${i}-${label}`} aria-current={current ? 'step' : undefined} className={cn('flex items-baseline gap-2', current && 'text-ink')}>
              <span aria-hidden className={cn('size-1.5 shrink-0 -translate-y-0.5 rounded-full', current ? 'animate-pulse bg-pen' : 'bg-rule-strong')} />
              {label}
            </li>
          );
        })}
      </ol>
      {reconnecting ? <p className="mt-2 text-sm text-warn">The connection dropped. Reconnecting.</p>
        : <p className="mt-2 text-sm text-ink-faint">{deep ? 'A deep memo can take a few minutes. You can leave this page and find it under recent questions.' : 'Nothing is shown until every number has been checked.'}</p>}
    </div>
  );
}
