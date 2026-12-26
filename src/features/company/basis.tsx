import { AsOf, AsOfEach } from '@/components/data/as-of';
import type { CompanyView, StatementLines } from '@/contracts';
import { cn } from '@/lib/utils';
import { list } from '@/lib/board/rules';
import { reportsOf } from '@/lib/ends';
import { currencyName, formatPeriod } from '@/lib/format';

const FORM_20F = /Form 20-F\), (.+?) accounts/;
/** The rules the accounts follow, for Indian companies we read through their US filing. */
export const accountingOf = (lines: readonly StatementLines[]): string | null => lines[0] ? FORM_20F.exec(lines[0].provenance.source)?.[1] ?? null : null;
/** Set only for a company whose accounts include a merger part-way through the years shown. */
export const mergerNoteOf = (company: Pick<CompanyView, 'dataGaps'>): string | null => company.dataGaps.find((g) => /\bmerged into\b/.test(g)) ?? null;

/** Where the figures come from and what they leave out, before the first chart rather than in small print. */
export function Basis({ company, annual }: { company: CompanyView; annual: readonly StatementLines[] }) {
  const newest = annual[0];
  if (!newest) return null;
  const rules = accountingOf(annual);
  const waiting = company.filings.find((f) => f.type === 'ANNUAL_REPORT' && !f.isUpload && f.periodEnd && f.periodEnd.slice(0, 10) > newest.periodEnd)?.periodEnd;
  const merger = mergerNoteOf(company);
  // Shown above in their own words, so not repeated in the list.
  const rest = company.dataGaps.filter((g) => g !== merger && !g.startsWith('Figures come from the annual report') && !g.startsWith('The annual report for the year to') && !g.startsWith('The company reports in'));
  // A bank states some ratios in a report of its own, which can be for a later year than these accounts.
  const accounts = reportsOf([{ source: newest.provenance.source }])[0]?.label;
  const others = company.metrics.flatMap(({ definition: d, latest: p }) => (p?.value != null && p.provenance && d.group !== 'valuation' && reportsOf([{ source: p.provenance.source }])[0]?.label !== accounts ? [{ name: d.label, end: p.periodEnd, source: p.provenance.source, url: p.provenance.sourceUrl }] : []));
  const facts: [string, React.ReactNode][] = [
    ['Source', <AsOf key="s" className="text-sm text-ink-soft" date={newest.periodEnd} label="Year to" source={newest.provenance.source} sourceUrl={newest.provenance.sourceUrl} />],
    ...(others.length ? [[`Source of ${others.length > 4 ? `${others.length} of the ratios` : list(others.map((o) => o.name))}`, <AsOfEach key="o" items={others} />] as [string, React.ReactNode]] : []),
    ...(rules ? [['Accounting rules', `${rules}. These can differ from the accounts the company publishes in India.`] as [string, string]] : []),
    ...(newest.currency === company.instrument.currency ? [] : [['Currency', `The company reports in ${currencyName(newest.currency)}, so amounts here are in ${currencyName(newest.currency)}. The share trades in ${currencyName(company.instrument.currency)}.`] as [string, string]]),
    ...(waiting ? [['Not here yet', `The report for the year to ${formatPeriod(waiting)} has been filed. Its figures are not in the public data we read yet, so these accounts end in ${formatPeriod(newest.periodEnd)}.`] as [string, string]] : []),
    ...(merger ? [['Read with care', merger] as [string, string]] : []),
  ];
  return (
    <aside aria-label="Where these figures come from" className={cn('rounded-md bg-sunken px-4 py-4 text-sm sm:px-5', facts.length === 1 && 'sm:flex sm:flex-wrap sm:items-start sm:justify-between sm:gap-x-10')}>
      <dl className={cn('grid gap-x-10 gap-y-3', facts.length > 1 && 'sm:grid-cols-2')}>
        {facts.map(([k, v]) => <div key={k}><dt className="font-semibold">{k}</dt><dd className="text-ink-soft">{v}</dd></div>)}
      </dl>
      {rest.length > 0 ? (
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer py-3 text-pen sm:min-h-0 sm:py-2">What is missing from this page ({rest.length})</summary>
          <ul className="max-w-prose list-disc space-y-1 pb-2 pl-5 text-ink-soft">{rest.map((g) => <li key={g}>{g}</li>)}</ul>
        </details>
      ) : null}
    </aside>
  );
}
