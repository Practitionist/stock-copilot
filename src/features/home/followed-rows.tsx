import Link from 'next/link';
import { StatusMark } from '@/components/data/status-mark';
import { textLink } from '@/components/ui/styles';
import type { ThesisView } from '@/contracts';
import { companyHref } from '@/features/settings/links';
import { STATUS_ORDER } from '@/features/thesis/status-text';
import { trendOf } from './figures';
import type { CompanyHistory } from './history';
import { TrendPair, TrendTable } from './trends';

/** One row for each company the person follows: how the business did, and where their reason stands. */
export function FollowedRows({ companies, theses }: { companies: readonly CompanyHistory[]; theses: readonly ThesisView[] }) {
  const rows = companies.map((c) => ({ ...c, trend: trendOf(c.metrics), thesis: theses.filter((t) => t.instrument.id === c.instrument.id).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status])[0] }));
  return (
    <>
      <ul className="divide-y divide-rule border-y border-rule">
        {rows.map(({ instrument, trend, thesis }) => (
          <li key={instrument.id} className="grid gap-x-6 gap-y-2 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
            <div className="min-w-0">
              <Link href={companyHref(instrument)} prefetch={false} className={`font-semibold break-words ${textLink}`}>{instrument.name}</Link>
              <span className="flex flex-wrap items-center gap-x-3 text-sm">
                {thesis ? <Link href={`/theses/${thesis.id}`} prefetch={false} className="inline-flex min-h-11 items-center gap-2 sm:min-h-8"><StatusMark status={thesis.status} /><span className="sr-only">, your thesis on {instrument.name}</span></Link>
                  : <Link href={`/theses/new?company=${encodeURIComponent(instrument.id)}`} prefetch={false} className={`inline-flex min-h-11 items-center sm:min-h-8 ${textLink}`}>Write why you own it</Link>}
              </span>
            </div>
            {trend ? <TrendPair name={instrument.name} trend={trend} /> : <span className="text-[13px] text-ink-faint">We do not have yearly figures for this company yet.</span>}
          </li>
        ))}
      </ul>
      <TrendTable caption="Revenue and net profit of companies you follow" companies={rows.map((r) => ({ name: r.instrument.name, trend: r.trend }))} />
    </>
  );
}
