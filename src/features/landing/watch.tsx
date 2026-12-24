import { StatusMark } from '@/components/data/status-mark';
import { formatByUnit } from '@/lib/format';
import { cn } from '@/lib/utils';
import { pick, valuesOf } from '@/features/company/figures';
import { shortName } from '@/features/company/name';
import type { StoryCompany } from './data';
import { changes, markOf, type Reason } from './stories';

/** Example reasons for a bank. Each year's result is worked out from the reported figure. */
const REASONS = [
  { key: 'casa', label: 'Low-cost deposits stay above 40%', short: 'Low-cost deposits', limit: 40, holds: 'above' },
  { key: 'gross_npa', label: 'Bad loans stay below 2%', short: 'Bad loans', limit: 2, holds: 'below' },
  { key: 'profit_growth_yoy', label: 'Profit grows every year', short: 'Profit growth', limit: 0, holds: 'above' },
] as const;

const WORDS: Record<number, string> = { 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight' };
export function Watch({ company }: { company: StoryCompany }) {
  const name = shortName(company.instrument);
  const c = pick(company.metrics, REASONS.map((r) => r.key), 'ANNUAL', 8);
  const reasons = REASONS.flatMap((r): (Reason & { short: string })[] => { const values = valuesOf(c, r.key); return values.some((v) => v !== null) ? [{ label: r.label, short: r.short, limit: r.limit, holds: r.holds, unit: 'percent', values }] : []; });
  if (reasons.length < 2) return null;
  const news = changes(reasons).slice(0, 3);
  const show = (r: Reason, v: number) => (r.limit < 5 && r.limit > 0 ? `${v.toFixed(2)}%` : formatByUnit(v, r.unit));
  return (
    <section aria-labelledby="watch" className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="lg:col-span-2">
        <h2 id="watch" className="text-4xl sm:text-5xl">{WORDS[c.periods.length] ?? c.periods.length} years of keeping an eye on it</h2>
        <p className="mt-3 max-w-2xl text-lg text-ink-soft">Suppose you had written down these reasons to own {name}, each with your limit, for example 40% for low-cost deposits. Here is each one, checked against every yearly report since.</p>
      </div>
      <div className="min-w-0">
        <table className="w-full table-fixed border-separate border-spacing-x-[3px] border-spacing-y-0 text-sm">
          <caption className="sr-only">Example reasons to own {name}, checked each year</caption>
          <thead><tr className="max-sm:sr-only"><th scope="col" className="w-40 text-left"><span className="sr-only">Reason</span></th>{c.periods.map((p, i) => <th key={p.label} scope="col" className={cn('tabular pb-2 text-center font-normal text-ink-soft', i < c.periods.length - 5 && 'max-md:hidden')}>{p.short}</th>)}</tr></thead>
          {reasons.map((r) => (
            <tbody key={r.label} className="max-sm:mb-5 max-sm:block">
              <tr className="max-sm:grid max-sm:grid-cols-5 max-sm:gap-1">
                <th scope="row" className="py-1.5 pr-3 text-left font-display text-lg leading-tight font-semibold max-sm:col-span-5 max-sm:pb-0">{r.label}</th>
                {c.periods.map((p, i) => {
                  const v = r.values[i], m = markOf(v, r);
                  return (
                    <td key={p.label} className={cn('py-1.5', i < c.periods.length - 5 && 'max-md:hidden')}>
                      <span className={cn('flex h-[4.5rem] flex-col items-center justify-center gap-1 rounded-sm', m === 'holds' ? 'bg-up-wash text-up' : m === 'broken' ? 'bg-down-wash text-down' : 'bg-sunken text-ink-faint')}>
                        <span className="tabular text-[13px] text-ink-soft sm:hidden">{p.short}</span>
                        <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="currentColor">{m === 'holds' ? <circle cx="8" cy="8" r="7" /> : m === 'broken' ? <path d="M1 1h14v14H1Zm4 2.6L3.6 5 6.6 8l-3 3L5 12.4l3-3 3 3 1.4-1.4-3-3 3-3L11 3.6l-3 3Z" fillRule="evenodd" /> : <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" />}</svg>
                        <span className="tabular font-semibold text-ink">{v == null ? 'None' : show(r, v)}</span><span className="sr-only">{m === 'holds' ? 'held' : m === 'broken' ? 'broken' : 'no figure'}</span>
                      </span>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          ))}
        </table>
        <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-ink-soft"><StatusMark status="INTACT" /><StatusMark status="BROKEN" /><span>The limits are examples. The figures are the bank’s own, from its US filings.</span></p>
      </div>
      {news.length > 0 ? (
        <aside aria-label="What you would have been told" className="self-start rounded-md bg-pen-wash px-5 py-4">
          <h3 className="text-xl">What you would have been told</h3>
          <ol className="mt-3 divide-y divide-rule-strong/35">
            {news.map((n) => (
              <li key={`${n.reason.label}${n.at}`} className="py-3 first:pt-0 last:pb-0">
                <p className="text-sm text-ink-soft">{c.periods[n.at]!.label.replace('Year to', 'After the year to')}</p>
                <p className="font-semibold">{reasons.find((r) => r === n.reason)?.short} {n.to === 'broken' ? 'crossed your limit' : 'came back inside your limit'}</p>
                <p className="flex flex-wrap items-center gap-x-3 text-sm"><StatusMark status={n.to === 'broken' ? 'BROKEN' : 'INTACT'} /><span className="tabular">{show(n.reason, n.value)}. Your limit, for example {show(n.reason, n.reason.limit)}</span></p>
              </li>
            ))}
          </ol>
        </aside>
      ) : null}
    </section>
  );
}
