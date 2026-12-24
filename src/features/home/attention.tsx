import Link from 'next/link';
import { StatusMark } from '@/components/data/status-mark';
import type { ThesisView } from '@/contracts';
import { shortName } from '@/features/company/name';
import { STATUS_ORDER } from '@/features/thesis/status-text';
import { cause } from '@/features/thesis/thesis-list';
import { formatDate } from '@/lib/format';
import { plural } from '@/lib/plural';
import { chartableCause, reasonFigures } from './figures';
import type { Histories } from './history';
import { ReasonChart } from './reason-chart';

/** Charts past this many would bury the rest of the page. The other theses are still listed. */
const CHARTS = 4;

/** The words about one thesis. The company is named only when the thesis's own title does not. */
function Words({ thesis }: { thesis: ThesisView }) {
  const why = cause(thesis);
  const named = thesis.title.toLowerCase().includes(shortName(thesis.instrument).toLowerCase());
  return (
    <Link href={`/theses/${thesis.id}`} className="group block min-w-0 self-start">
      <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="min-w-0 text-lg font-semibold break-words text-pen group-hover:underline">{thesis.title}</span>
        <StatusMark status={thesis.status} />
      </span>
      {named ? null : <span className="block text-ink-soft">{thesis.instrument.name}</span>}
      {why ? <span className="mt-1 block break-words">{thesis.status === 'BROKEN' ? 'Not met' : 'Getting weaker'}: &ldquo;{why}&rdquo;</span> : null}
      <span className="mt-1 block text-[13px] text-ink-faint">{plural(thesis.claims.length, 'reason')}{thesis.lastCheckedAt ? `, last checked ${formatDate(thesis.lastCheckedAt)}` : ''}</span>
    </Link>
  );
}

/** Theses that changed, broken ones first: the words, and beside them the reason drawn against the person's limit. */
export function Attention({ theses, history }: { theses: readonly ThesisView[]; history: Histories }) {
  const sorted = [...theses].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  return (
    <ul className="divide-y divide-rule border-y border-rule">
      {sorted.map((t, i) => {
        const claim = i < CHARTS ? chartableCause(t.claims) : null;
        const metrics = history.get(t.instrument.id)?.metrics;
        const drawn = claim !== null && reasonFigures(claim, metrics ?? []) !== null;
        return (
          <li key={t.id} className="grid gap-x-10 gap-y-3 py-4 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
            <Words thesis={t} />
            {drawn ? <div className="min-w-0"><ReasonChart company={t.instrument.name} claim={claim} metrics={metrics} /></div> : null}
          </li>
        );
      })}
    </ul>
  );
}
