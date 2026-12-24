import Link from 'next/link';
import { Suspense } from 'react';
import { StatusMark } from '@/components/data/status-mark';
import { Skeleton } from '@/components/ui/skeleton';
import type { ClaimView, ThesisView } from '@/contracts';
import { formatDate } from '@/lib/format';
import { plural } from '@/lib/plural';
import type { Operator } from '@/server/thesis/check';
import type { ReasonHistory } from './history';
import type { Measure } from './measures';
import { comparable, reasonFigures, resultsOver } from './reason-figures';
import { ReasonMarks } from './reason-marks';
import { STATUS_ORDER } from './status-text';

/** The reason behind the status: the first broken or weakening one, in the person's own words. */
export const cause = (t: ThesisView): string | null => t.claims.find((c) => c.status === 'BROKEN')?.text ?? t.claims.find((c) => c.status === 'WEAKENING')?.text ?? null;

function OverTime({ claim, measures }: { claim: ClaimView; measures: readonly Measure[] }) {
  const measure = measures.find((m) => m.key === claim.metricKey);
  const f = measure && claim.threshold !== null && claim.operator ? reasonFigures(measure, claim.periodType ?? 'ANNUAL') : null;
  // Without a line of figures there is still today's result.
  if (!measure || !f || !comparable(f, claim.text)) return <StatusMark status={claim.status} className="text-[13px]" />;
  return <ReasonMarks periods={f.periods} results={resultsOver(measure, claim.periodType ?? 'ANNUAL', claim.operator as Operator, claim.threshold!, f.periods, claim.text)} />;
}
async function Reasons({ thesis, history }: { thesis: ThesisView; history: Promise<ReasonHistory> }) {
  const measures = (await history).get(thesis.instrument.id) ?? [];
  return (
    <ul aria-label="Reasons" className="space-y-1">
      {thesis.claims.map((c) => (
        <li key={c.id} className="flex min-h-6 flex-wrap items-center justify-between gap-x-4 text-sm">
          <span className="min-w-0 flex-1 basis-48 truncate text-ink-soft" title={c.text}>{c.text}</span>
          <OverTime claim={c} measures={measures} />
        </li>
      ))}
    </ul>
  );
}

/** One strip per thesis, the ones that need reading first on top. `history` adds a row of marks for each reason and may still be on its way. */
export function ThesisList({ theses, history }: { theses: readonly ThesisView[]; history?: Promise<ReasonHistory> }) {
  const sorted = [...theses].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {sorted.map((t) => {
        const why = t.status === 'BROKEN' || t.status === 'WATCH' ? cause(t) : null;
        return (
          <li key={t.id} className={`relative py-4 focus-within:bg-sunken hover:bg-sunken ${history ? 'grid gap-x-10 gap-y-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]' : ''}`}>
            <div className="min-w-0">
              {/* The link covers the whole strip, so there is one stop per thesis for keyboard and screen reader. */}
              <Link href={`/theses/${t.id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 after:absolute after:inset-0">
                <span className="min-w-0 font-semibold break-words text-pen">{t.title}</span> <StatusMark status={t.status} />
              </Link>
              <p className="text-ink-soft">{t.instrument.name}</p>
              {why && !history ? <p className="break-words">{t.status === 'BROKEN' ? 'Not met' : 'Getting weaker'}: &ldquo;{why}&rdquo;</p> : null}
              <p className="text-[13px] text-ink-faint">{plural(t.claims.length, 'reason')}{t.lastCheckedAt ? `, last checked ${formatDate(t.lastCheckedAt)}` : ', not checked yet'}</p>
            </div>
            {history ? <Suspense fallback={<div className="space-y-1">{t.claims.map((c) => <Skeleton key={c.id} className="h-6 w-full" />)}</div>}><Reasons thesis={t} history={history} /></Suspense> : null}
          </li>
        );
      })}
    </ul>
  );
}
