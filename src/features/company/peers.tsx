import Link from 'next/link';
import { colorVar } from '@/components/charts/types';
import { NotAvailable } from '@/components/data/not-available';
import { textLink } from '@/components/ui/styles';
import { METRIC_BY_KEY } from '@/contracts';
import { endsDiffer, olderEnd } from '@/lib/ends';
import { formatByUnit, formatPeriod } from '@/lib/format';
import { cn } from '@/lib/utils';
import { shortName } from './name';
import type { PeerSet } from './page-data';

const hrefOf = (i: { exchange: string; symbol: string }) => `/companies/${encodeURIComponent(i.exchange)}/${encodeURIComponent(i.symbol)}`;
const endsOf = (r: PeerSet['rows'][number]): string[] => Object.values(r.points).flatMap((p) => (p?.value != null ? [p.periodEnd] : []));
/** One small bar chart per measure, with this company picked out. */
export function PeerBars({ set, compareHref, note }: { set: PeerSet; compareHref: string; note?: string | null }) {
  if (set.rows.length < 2) return <p className="text-ink-soft">We do not hold figures for another company in this line of business yet.</p>;
  const [me, ...others] = set.rows;
  return (
    <div>
      {set.abroad ? <p className="mb-5 max-w-prose text-ink-soft">We do not hold another {me!.instrument.country === 'IN' ? 'Indian' : 'US'} company in this line of business yet. {others.map((o) => shortName(o.instrument)).join(' and ')} {others.length === 1 ? 'is' : 'are'} the nearest we have, in a different market with different rules.</p> : null}
      <div className="grid gap-x-12 gap-y-9 sm:grid-cols-2">
        {set.keys.map((key) => {
          const d = METRIC_BY_KEY.get(key)!;
          const values = set.rows.map((r) => r.points[key]?.value ?? null);
          const known = values.filter((v) => v !== null);
          if (known.length === 0) return null;
          const low = Math.min(0, ...known), span = Math.max(0, ...known) - low || 1;
          const rows = [...set.rows].sort((a, b) => (b.points[key]?.value ?? -Infinity) - (a.points[key]?.value ?? -Infinity));
          return (
            <section key={key} aria-label={`${d.label}, beside peers`} className="panel p-4">
              <h3 className="text-xl">{d.label.replace(' (EBIT)', '')}</h3>
              <p className="text-[13px] text-ink-soft">{key === 'operating_margin' ? 'What is left from each sale after running costs' : d.plain}</p>
              <ul className="mt-3 space-y-2.5">
                {rows.map((r) => {
                  const p = r.points[key], own = r === me, v = p?.value ?? null;
                  return (
                    <li key={r.instrument.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)_4rem] items-center gap-3 text-sm">
                      {own ? <strong className="truncate">{shortName(r.instrument)}</strong> : <Link href={hrefOf(r.instrument)} className="flex min-h-6 items-center text-pen underline-offset-4 hover:underline"><span className="truncate">{shortName(r.instrument)}</span></Link>}
                      <span aria-hidden className="relative h-5">
                        {low < 0 ? <span className="absolute -inset-y-1 w-px bg-ink-soft" style={{ left: `${(-low / span) * 100}%` }} /> : null}
                        {v === null ? <span className="absolute inset-y-0 my-auto h-px w-full border-t border-dashed border-rule-strong" /> : <span className="viz-grow-x absolute inset-y-0 min-w-px rounded-r-[3px]" style={{ left: `${((Math.min(0, v) - low) / span) * 100}%`, width: `${(Math.abs(v) / span) * 100}%`, background: colorVar(own ? 1 : 'mute') }} />}
                      </span>
                      <span className={cn('tabular text-right', own && 'font-semibold')}>{v === null ? <NotAvailable reason={p?.reason} /> : formatByUnit(v, d.unit)}{v !== null && olderEnd(p?.periodEnd, endsOf(r)) ? <span className="block text-[13px] font-normal text-ink-faint">{olderEnd(p?.periodEnd, endsOf(r))}</span> : null}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      {note ? <p className="mt-5 max-w-prose text-sm text-ink-soft">{note}</p> : null}
      <p className="mt-5 text-sm text-ink-soft">Newest full year held for each: {set.rows.map((r) => { const end = endsOf(r).sort().at(-1); return `${shortName(r.instrument)}, ${end ? formatPeriod(end) : 'none'}`; }).join('; ')}.{set.rows.some((r) => endsDiffer(endsOf(r))) ? ' An older figure has its date beside it.' : ''} <Link href={compareHref} className={textLink}>Compare them side by side</Link></p>
    </div>
  );
}
