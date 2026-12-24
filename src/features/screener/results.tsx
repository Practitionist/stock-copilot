import Link from 'next/link';
import { CompareBar } from '@/components/charts/compare-bar';
import { fromMetrics } from '@/components/charts/from-metrics';
import { Sparkline } from '@/components/charts/sparkline';
import { Pagination } from '@/components/ui/pagination';
import { textLink } from '@/components/ui/styles';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { amountCurrency, METRIC_BY_KEY, type MetricSeries, type ScreenQuery } from '@/contracts';
import { companyHref } from '@/features/settings/links';
import { currencyName, formatMetric, formatPeriod } from '@/lib/format';
import type { PageCompany } from '@/server/screener';
import { Gap } from './gaps';
import { barCap, type Look } from './look';
import { limitInWords } from './in-words';
import { hrefForQuery } from './url';

type Instrument = PageCompany['instrument'];
const isAmount = (key: string) => METRIC_BY_KEY.get(key)?.unit === 'currency';
type Amounts = ReturnType<typeof amountCurrency>;
/** An amount in another currency than the column's is not ranked, so it is not drawn beside the others either. A column without one shows each amount in its own. */
const ranked = (m: MetricSeries, amounts: Amounts): number | null => (m.latest && (!isAmount(m.definition.key) || !amounts || m.latest.currency === amounts) ? m.latest.value : null);
const currencyIn = (m: MetricSeries, i: Instrument) => (m.latest?.currency === 'USD' || m.latest?.currency === 'INR' ? m.latest.currency : i.currency);
const newestEnd = (metrics: readonly MetricSeries[]) => metrics.flatMap((m) => (m.latest?.value != null ? m.latest.periodEnd : [])).sort().at(-1);

function Figure({ metric, instrument, column, limits, amounts, end }: { metric: MetricSeries; instrument: Instrument; column: readonly (number | null)[]; limits: readonly number[]; amounts: Amounts; end?: string }) {
  const { key, label, unit } = metric.definition;
  const value = ranked(metric, amounts);
  // Rupees and dollars in one column have no common scale.
  const mixed = isAmount(key) && !amounts;
  const currency = currencyIn(metric, instrument);
  if (value === null) {
    const other = metric.latest?.value != null ? metric.latest.currency : null;
    return <Gap metricKey={key} kind={instrument.entityType} reason={other ? `Reported in ${currencyName(other)}, so it is not ranked against amounts in ${currencyName(amounts ?? instrument.currency)}. The company page shows it.` : metric.latest?.reason} />;
  }
  const c = fromMetrics({ series: [metric], periodType: 'ANNUAL', limit: 8 });
  const older = end && metric.latest!.periodEnd !== end ? formatPeriod(metric.latest!.periodEnd) : null;
  return (
    <span className="block w-44 max-w-full sm:w-full sm:min-w-36">
      {mixed ? <span className="tabular block text-right">{formatMetric(metric.latest!, unit)}</span> : <CompareBar value={value} all={column} cap={barCap([...column, ...limits])} marker={limits} unit={unit} currency={currency} />}
      <Sparkline values={c.series[0]?.values ?? []} label={`${instrument.name}, ${label}`} unit={unit} currency={currency} height={30} className="mt-1 block w-full" />
      {older ? <span className="block text-right text-[13px] text-ink-faint">year to {older}</span> : null}
    </span>
  );
}

export function Results({ query, look, columns, companies, total }: { query: ScreenQuery; look: Look; columns: readonly string[]; companies: readonly PageCompany[]; total: number }) {
  const sortHref = (key: string) => hrefForQuery({ ...query, page: 1, sort: { metricKey: key, direction: query.sort?.metricKey === key && query.sort.direction === 'desc' ? 'asc' : 'desc' } }, look);
  // Amounts in two currencies have no common order.
  const amounts = amountCurrency(query);
  const sortable = (key: string) => amounts !== null || !isAmount(key);
  const filtersOn = (key: string) => query.filters.filter((f) => f.metricKey === key);
  const inColumn = (key: string) => companies.map((c) => ranked(c.metrics.find((m) => m.definition.key === key)!, amounts));
  const limited = columns.some((k) => filtersOn(k).length > 0);
  return (
    <>
      <p className="text-[13px] text-ink-soft">Bars compare the companies on this page. {limited ? 'The upright mark is your limit. ' : ''}The line under each bar shows up to eight years.</p>
      {columns.filter(sortable).length > 0 ? (
        <p className="text-sm sm:hidden">
          <span className="text-ink-soft">Sort by </span>
          {columns.filter(sortable).map((key) => <Link key={key} href={sortHref(key)} scroll={false} className={`mr-3 inline-flex min-h-11 items-center ${textLink}`}>{METRIC_BY_KEY.get(key)!.label}</Link>)}
        </p>
      ) : null}
      <Table stack caption="Companies matching your filters" hideCaption>
        <THead>
          <Tr>
            <Th>Company</Th>
            {columns.map((key) => {
              const active = query.sort?.metricKey === key ? query.sort.direction : null;
              return (
                <Th key={key} numeric aria-sort={active ? (active === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {sortable(key) ? <Link href={sortHref(key)} scroll={false} className={textLink}>{METRIC_BY_KEY.get(key)!.label}</Link> : METRIC_BY_KEY.get(key)!.label}
                  {active ? <span aria-hidden> {active === 'asc' ? '↑' : '↓'}</span> : null}
                  {filtersOn(key).map((f, i) => <span key={i} className="block text-[13px] font-normal">{limitInWords(f, query)}</span>)}
                </Th>
              );
            })}
          </Tr>
        </THead>
        <TBody>
          {companies.map(({ instrument, metrics }) => {
            const end = newestEnd(metrics);
            return (
              <Tr key={instrument.id}>
                <Th scope="row" className="font-normal sm:min-w-52">
                  <Link href={companyHref(instrument)} className={`text-base ${textLink}`}>{instrument.name}</Link>
                  <span className="block text-[13px] text-ink-faint">{instrument.exchange} {instrument.symbol}{instrument.sector ? ` · ${instrument.sector}` : ''}</span>
                  {end ? <span className="block text-[13px] text-ink-faint">Year to {formatPeriod(end)}</span> : null}
                </Th>
                {metrics.map((m) => (
                  <Td key={m.definition.key} numeric label={m.definition.label}>
                    <Figure metric={m} instrument={instrument} column={inColumn(m.definition.key)} limits={filtersOn(m.definition.key).map((f) => f.value)} amounts={amounts} end={end} />
                  </Td>
                ))}
              </Tr>
            );
          })}
        </TBody>
      </Table>
      <Pagination page={query.page} pageCount={Math.min(500, Math.ceil(total / query.pageSize))} hrefFor={(page) => hrefForQuery({ ...query, page }, look)} />
    </>
  );
}
