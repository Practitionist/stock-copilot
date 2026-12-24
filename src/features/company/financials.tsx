import type { ReactNode } from 'react';
import { MetricTable } from '@/components/data/metric-table';
import { Tabs } from '@/components/ui/tabs';
import type { CompanyView, StatementLines } from '@/contracts';
import { mergerNoteOf } from './basis';
import { BadLoanChart, BankReturnsChart, CashChart, DebtChart, DepositChart, FlowChart, FundingChart, GrowthChart, InterestChart, LendingChart, MarginChart, ReturnsChart, type ChartInput } from './charts';
import { coversTwelveMonths, hasValues, pick, type PeriodType } from './figures';
import { shortName } from './name';
import { groupsFor } from './sections';

interface Props { company: CompanyView; annual: readonly StatementLines[]; quarterly: readonly StatementLines[] }
const isLender = (c: CompanyView) => c.instrument.entityType === 'BANK' || c.instrument.entityType === 'NBFC';
const held = (c: CompanyView, p: PeriodType) => c.metrics.some((m) => m.history.some((h) => h.periodType === p && h.value !== null));

function Charts({ company, lines, periodType }: { company: CompanyView; lines: readonly StatementLines[]; periodType: PeriodType }) {
  const i: ChartInput = { name: shortName(company.instrument), metrics: company.metrics, lines, periodType, mergerNote: mergerNoteOf(company) };
  const wide = 'lg:col-span-2';
  const badLoans = hasValues(pick(company.metrics, ['gross_npa'], periodType), 'gross_npa');
  // In full beside the first chart, then only the sentence that names the merger.
  const brief = { ...i, mergerNote: i.mergerNote?.split(/(?<=\.) /)[0] ?? null };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-14 lg:grid-cols-2">
      {isLender(company) ? (
        <>
          <GrowthChart {...i} lender className={wide} />
          <InterestChart {...brief} className={wide} />
          <DepositChart {...brief} /><LendingChart {...brief} />
          <BankReturnsChart {...i} className={badLoans ? undefined : wide} /><BadLoanChart {...i} />
          <FlowChart {...i} lender className={wide} />
          <FundingChart {...i} className={wide} />
        </>
      ) : (
        <>
          <GrowthChart {...i} className={wide} />
          <MarginChart {...i} /><CashChart {...i} />
          <FlowChart {...i} className={wide} />
          <ReturnsChart {...i} /><DebtChart {...i} />
        </>
      )}
    </div>
  );
}

/** The same charts for full years and for single quarters. Companies that report only yearly get no switch. */
export function Financials({ company, annual, quarterly }: Props) {
  const yearly = <Charts company={company} lines={annual} periodType="ANNUAL" />;
  if (!held(company, 'QUARTER')) return <>{yearly}</>;
  return <Tabs label="Reporting period" tabs={[{ value: 'ANNUAL', label: 'Yearly', content: yearly }, { value: 'QUARTER', label: 'Quarterly', content: <Charts company={company} lines={quarterly} periodType="QUARTER" /> }]} />;
}

function Period({ company, periodType }: { company: CompanyView; periodType: PeriodType }) {
  return (
    <div className="space-y-10">
      {groupsFor(company.metrics, periodType).map((g) => (
        <div key={g.group}>
          <h3 className="text-lg">{g.title}</h3>
          <p className="mb-2 text-ink-soft">{g.intro}</p>
          {periodType === 'ANNUAL' ? <MetricTable series={g.series} periodType="ANNUAL" caption={`${g.title}, yearly`} hideCaption /> : (
            <div className="space-y-5">
              {([[false, 'The quarter itself', 'quarterly'], [true, 'Last 12 months, to the end of each quarter', 'last 12 months']] as const).map(([trailing, title, what]) => {
                const series = g.series.filter((s) => coversTwelveMonths(s.definition.key) === trailing);
                return series.length ? <div key={what}><h4 className="mb-1 font-sans text-sm font-semibold">{title}</h4><MetricTable series={series} periodType="QUARTER" caption={`${g.title}, ${what}`} hideCaption /></div> : null;
              })}
            </div>
          )}
          {g.missing.length > 0 ? (
            <details className="mt-1 text-sm text-ink-soft">
              <summary className="min-h-11 cursor-pointer py-3 sm:min-h-0 sm:py-2">Not available: {g.missing.map((m) => m.label).join(', ')}</summary>
              <ul className="list-disc space-y-1 pl-5">{g.missing.map((m) => <li key={m.label}>{m.label}: {m.reason}</li>)}</ul>
            </details>
          ) : null}
        </div>
      ))}
    </div>
  );
}
/** Every measure we hold, folded away so the charts come first. */
export function AllFigures({ company }: { company: CompanyView }): ReactNode {
  const tabs = (['ANNUAL', 'QUARTER'] as const).filter((p) => held(company, p)).map((p) => ({ value: p, label: p === 'ANNUAL' ? 'Yearly' : 'Quarterly', content: <Period company={company} periodType={p} /> }));
  const count = company.metrics.filter((m) => m.history.some((h) => h.value !== null)).length;
  return (
    <details className="border-y border-rule-strong">
      <summary className="flex min-h-14 cursor-pointer items-center py-3 font-semibold marker:content-none"><svg aria-hidden viewBox="0 0 16 16" className="mr-2 size-4 shrink-0 [details[open]_&]:rotate-90" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 3 5 5-5 5" /></svg>Show all {count} calculated measures as tables</summary>
      <div className="pb-6">{tabs.length > 1 ? <Tabs label="Reporting period for the tables" tabs={tabs} /> : tabs[0]?.content}</div>
    </details>
  );
}
