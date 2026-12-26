import Link from 'next/link';
import { NotAvailable } from '@/components/data/not-available';
import { textLink } from '@/components/ui/styles';
import type { CompanyView } from '@/contracts';
import { companyHref } from '@/features/settings/links';
import { olderEnd } from '@/lib/ends';
import { formatDate, formatMetric, type UnitKind } from '@/lib/format';
import { fiscalPeriod, reportingCurrency, type Cell, type CompareGroup } from './rows';

const GROUP: Record<CompareGroup['group'], string> = {
  growth: 'Growth', profitability: 'Profitability', cash: 'Cash', balance: 'Debt and balance sheet', valuation: 'Price compared with the business',
  forensic: 'Accounting checks', lender: 'Banks and lenders only', ownership: 'Ownership',
};

/** `end`: the date under the company's name. A figure of another year says so. */
function Value({ cell, unit, end }: { cell: Cell; unit: UnitKind; end: string | null }) {
  if (cell.kind === 'not_applicable') return <span className="text-sm text-ink-faint">Not applicable</span>;
  if (cell.kind === 'none') return <NotAvailable reason="Not in the filings we hold." />;
  const { point } = cell;
  if (point.value == null) return <NotAvailable reason={point.reason} />;
  const other = end ? olderEnd(point.periodEnd, [end]) : null;
  return <span className="tabular">{formatMetric(point, unit)}{other ? <span className="block text-[13px] text-ink-faint">{other}</span> : null}</span>;
}

/**
 * Companies are columns on a wide screen. On a phone each measure becomes a block listing the companies,
 * so nothing has to scroll sideways.
 */
export function Comparison({ companies, groups }: { companies: CompanyView[]; groups: CompareGroup[] }) {
  return (
    <>
      <table className="table-stack w-full table-fixed border-collapse text-left text-sm" role="table">
        <caption className="sr-only">Companies side by side</caption>
        <thead className="sm:sticky sm:top-14 sm:z-10 sm:bg-paper">
          <tr role="row">
            <th role="columnheader" scope="col" className="border-b border-rule-strong py-2 pr-2 text-ink-soft sm:w-[26%]">Measure</th>
            {companies.map((c) => (
              <th key={c.instrument.id} role="columnheader" scope="col" className="border-b border-rule-strong px-2 py-2 text-right align-bottom break-words">
                <Link href={companyHref(c.instrument)} className={textLink}>{c.instrument.name}</Link>
                <span className="block text-[13px] font-normal text-ink-faint">{fiscalPeriod(c) ? `Year to ${formatDate(fiscalPeriod(c))}` : 'No accounts yet'} · {reportingCurrency(c)}</span>
              </th>
            ))}
          </tr>
        </thead>
        {groups.map(({ group, rows }) => (
          <tbody key={group} role="rowgroup">
            <tr role="row"><th role="rowheader" scope="rowgroup" colSpan={companies.length + 1} className="border-b border-rule pt-5 pb-1 text-left font-display text-lg">{GROUP[group]}</th></tr>
            {rows.map(({ metric, cells }) => (
              <tr key={metric.key} role="row" className="border-b border-rule">
                <th scope="row" role="rowheader" className="py-2 pr-2 text-left align-top font-semibold">
                  {metric.label}<span className="block text-[13px] font-normal text-ink-faint">{metric.plain}.</span>
                </th>
                {cells.map((cell, i) => (
                  <td key={companies[i].instrument.id} role="cell" data-label={companies[i].instrument.name} className="px-2 py-2 text-right align-top last:pr-0">
                    <Value cell={cell} unit={metric.unit} end={fiscalPeriod(companies[i])} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </>
  );
}
