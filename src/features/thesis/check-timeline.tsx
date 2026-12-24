import { ChartFrame } from '@/components/charts/chart-frame';
import { eventsTable } from '@/components/charts/tables';
import { Timeline, type EventTone } from '@/components/charts/timeline';
import { StatusMark } from '@/components/data/status-mark';
import { formatDate } from '@/lib/format';
import { plural } from '@/lib/plural';
import type { CheckChange, TriggerKind } from '@/server/thesis';

const SHORT: Record<TriggerKind, string> = { limit: 'new limit', created: 'first check', manual: 'your own check', price: 'new price', accounts: 'new accounts', filing: 'new filing', other: 'new figures' };
const TONE: Record<CheckChange['result'], EventTone> = { HOLDS: 'up', WEAKENING: 'warn', BROKEN: 'down', NO_DATA: 'mute' };
const WORD: Record<CheckChange['result'], string> = { HOLDS: 'Intact', WEAKENING: 'Watch', BROKEN: 'Broken', NO_DATA: 'No figure' };
const cause = ({ kind, name }: CheckChange['trigger']): string => ({
  limit: name ?? 'You changed the limit', created: 'You saved this reason', manual: 'You checked or edited the thesis', price: 'A new share price', accounts: name ? `New accounts: ${name}` : 'New accounts', filing: `New filing: ${name}`, other: 'New figures arrived',
})[kind];
const RECENT = 6;

/** When each reason held, weakened or broke, and what set the check off. `changes` is newest first. */
export function CheckTimeline({ changes }: { changes: readonly CheckChange[] }) {
  const moved = changes.filter((c) => c.before !== null);
  const first = changes.at(-1);
  if (!first) return <p className="text-ink-soft">No reason has been checked yet. When one is, the date, the result and what set it off appear here.</p>;
  if (moved.length === 0) return <p className="text-ink-soft">First checked on {formatDate(first.checkedAt)}, and no reason has changed since. When one weakens, breaks or recovers, the date and the cause appear here.</p>;
  const events = changes.map((c) => ({ id: c.id, date: c.checkedAt, title: `Reason ${c.ordinal}, ${SHORT[c.trigger.kind]}`, status: WORD[c.result], tone: TONE[c.result], detail: `${cause(c.trigger)}. ${c.explanation}` }));
  return (
    <>
      <ChartFrame title={`${plural(moved.length, 'change')} since ${formatDate(first.checkedAt)}`} subtitle="Marked when a check found something different, or you changed a limit." table={eventsTable('When each reason changed', events)} source={{ name: null }}>
        <Timeline label="When each reason changed" events={events} />
      </ChartFrame>
      <ol className="mt-5 divide-y divide-rule border-y border-rule">
        {moved.slice(0, RECENT).map((c) => (
          <li key={c.id} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <p className="flex flex-wrap items-baseline gap-x-3 sm:block"><StatusMark status={c.result} /><time dateTime={c.checkedAt} className="text-[13px] text-ink-faint sm:block">{formatDate(c.checkedAt)}</time></p>
            <div className="min-w-0 break-words">
              {/* The sentence is today's. An older check was made against the limit it states itself. */}
              <p>Reason {c.ordinal}{changes.some((x) => x.claimId === c.claimId && x.trigger.kind === 'limit' && x.checkedAt > c.checkedAt) ? ', with its earlier limit' : `: ${c.text}`}</p>
              <p className="text-sm text-ink-soft">{cause(c.trigger)}. {c.explanation}</p>
            </div>
          </li>
        ))}
      </ol>
      {moved.length > RECENT ? <p className="mt-2 text-sm text-ink-soft">The {RECENT} newest are listed. The table above has {changes.length === 100 ? 'the newest 100' : 'all of them'}.</p> : null}
    </>
  );
}
