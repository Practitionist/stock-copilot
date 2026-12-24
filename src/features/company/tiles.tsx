import { MetricTile, metricTile } from '@/components/charts/metric-tile';
import type { CompanyView, MetricSeries, StatementLines } from '@/contracts';
import { COLORS, lineMetric, loanItem, metricOf, otherDeposits } from './figures';

/** In order of interest. The first six with a figure for the newest year are shown, so a tile is never empty. */
const GENERAL = ['revenue', 'net_income', 'operating_margin', 'ocf', 'roce', 'debt_to_equity', 'roe', 'receivable_days', 'net_margin'];
const LENDER = ['net_income', 'netInterestIncome', 'deposits', 'casa', 'roe', 'gross_npa', 'nim', 'capital_adequacy', 'loans', 'roa', 'revenue'];

export function bankLines(lines: readonly StatementLines[]): MetricSeries[] {
  return [
    lineMetric(lines, 'netInterestIncome', 'Net interest income', 'Interest earned, less interest paid', true), lineMetric(lines, 'deposits', 'Deposits', 'Money customers keep with the bank', true),
    lineMetric(lines, 'loans' as 'netAdvances', 'Loans', 'Money lent to customers', null, (l) => l.values[loanItem(lines)]), lineMetric(lines, 'otherDeposits', 'Fixed deposits', '', null, otherDeposits),
  ];
}
export function headlineTiles(company: Pick<CompanyView, 'instrument' | 'metrics'>, annual: readonly StatementLines[], take = 6): MetricSeries[] {
  const lender = company.instrument.entityType === 'BANK' || company.instrument.entityType === 'NBFC';
  const all = lender ? [...company.metrics, ...bankLines(annual)] : company.metrics;
  return (lender ? LENDER : GENERAL).flatMap((k) => { const s = metricOf(all, k); return s?.latest?.value != null ? [s] : []; }).slice(0, take);
}
export function Tiles({ series }: { series: readonly MetricSeries[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
      {series.map((s) => {
        const tile = metricTile(s, COLORS[s.definition.key]);
        // One source line under the tiles says where all of them come from.
        return <MetricTile key={s.definition.key} {...tile} history={tile.history?.slice(-8)} label={s.definition.label.replace(' (EBIT)', '')} source={null} sourceUrl={null} />;
      })}
    </div>
  );
}
