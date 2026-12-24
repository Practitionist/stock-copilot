import type { ReactNode } from 'react';
import { amount } from '@/components/charts/amount';
import { BarSeries } from '@/components/charts/bar-series';
import { ChartFrame } from '@/components/charts/chart-frame';
import { Combo } from '@/components/charts/combo';
import { LineArea } from '@/components/charts/line-area';
import { buildFlow, flowInput, MoneyFlow } from '@/components/charts/money-flow';
import { SegmentBar } from '@/components/charts/segment-bar';
import { flowTable, partsTable, seriesTable } from '@/components/charts/tables';
import type { Series, UnitKind } from '@/components/charts/types';
import type { MetricSeries, StatementLines } from '@/contracts';
import { formatPeriod, formatPercent, type CurrencyCode } from '@/lib/format';
import { asTwelveMonths, COLORS, hasValues, lineMetric, loanItem, otherDeposits, pick, valuesOf, withBreaks, type ChartFigures, type PeriodType } from './figures';
import * as find from './findings';

export interface ChartInput {
  /** Short name used in titles: "Infosys". */
  name: string;
  metrics: readonly MetricSeries[];
  /** Newest first, of the same period type. */
  lines: readonly StatementLines[];
  periodType: PeriodType;
  /** A caution that applies to amounts that cross a merger. */
  mergerNote?: string | null;
  headingLevel?: 2 | 3 | 4;
  className?: string;
  /** Used where the finding is told beside the chart instead of in its title. */
  titleAs?: ReactNode;
  subtitleAs?: string;
  height?: number;
}
const noun = (p: PeriodType) => (p === 'ANNUAL' ? 'by financial year' : 'by quarter');
/** Quarters are seasonal, so the first and last on a chart must be the same quarter: 13, 9 or 5 of them. */
const limitFor = (metrics: readonly MetricSeries[], key: string, p: PeriodType) => {
  if (p === 'ANNUAL') return 8;
  const held = metrics.find((m) => m.definition.key === key)?.history.filter((h) => h.periodType === p && h.value !== null).length ?? 0;
  return [13, 9, 5].find((n) => held >= n) ?? 5;
};
const say = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' ') || undefined;
const codeOf = (c: { currency?: CurrencyCode }): CurrencyCode => c.currency ?? 'INR';
const caption = (i: ChartInput, what: string) => `${i.name}, ${what}, ${i.periodType === 'ANNUAL' ? 'yearly' : 'quarterly'}`;
const tableOf = (i: ChartInput, what: string, c: ChartFigures, unit: UnitKind, extra: Partial<Record<string, UnitKind>> = {}) =>
  seriesTable({ caption: caption(i, what), periods: c.periods, series: c.series.map((s) => ({ ...s, ...(extra[s.id] ? { unit: extra[s.id] } : {}) })), unit, currency: c.currency });
const Empty = ({ i, title, why }: { i: ChartInput; title: string; why: string }) => <ChartFrame className={i.className} headingLevel={i.headingLevel} title={title} table={{ caption: title, columns: [], rows: [] }} source={{ name: null }} empty={why}>{null}</ChartFrame>;

export function GrowthChart(i: ChartInput & { lender?: boolean }) {
  const c = pick(i.metrics, ['revenue', 'net_income'], i.periodType, limitFor(i.metrics, 'revenue', i.periodType));
  if (!hasValues(c, 'revenue', 1)) return null;
  const f = find.growth({ revenue: valuesOf(c, 'revenue'), profit: valuesOf(c, 'net_income'), periods: c.periods, lender: i.lender });
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={i.subtitleAs ?? say(f.detail ?? `Revenue and net profit ${noun(i.periodType)}.`)} source={c.source} table={tableOf(i, 'revenue and net profit', c, 'currency')} note={say(i.lender ? 'A bank’s revenue is what is left after paying interest on its deposits, plus fees.' : null, i.mergerNote)}>
      <BarSeries label={`${i.name}, revenue and net profit ${noun(i.periodType)}`} {...c} unit="currency" height={i.height ?? 320} />
    </ChartFrame>
  );
}

export function MarginChart(i: ChartInput) {
  const keys = ['gross_margin', 'operating_margin', 'net_margin'];
  const all = pick(i.metrics, keys, i.periodType, limitFor(i.metrics, 'net_margin', i.periodType));
  // A margin with no value at all would add an empty entry to the key.
  const c = { ...all, series: all.series.filter((s) => s.values.some((v) => v !== null)).map((s) => ({ ...s, name: s.name.replace(' (EBIT)', '') })) };
  if (c.series.length === 0) return null;
  const main = c.series.find((s) => s.id === 'operating_margin') ?? c.series.at(-1)!;
  const f = find.margins({ name: i.name, margin: main.values, label: main.name, periods: c.periods });
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={i.subtitleAs ?? say(f.detail ?? 'Margins, as a share of sales.')} source={c.source} table={tableOf(i, 'margins', c, 'percent')}>
      <LineArea label={`${i.name}, margins ${noun(i.periodType)}`} {...c} unit="percent" height={i.height ?? 280} />
    </ChartFrame>
  );
}

export function CashChart(i: ChartInput) {
  const c = pick(i.metrics, ['net_income', 'ocf'], i.periodType, limitFor(i.metrics, 'net_income', i.periodType));
  if (!hasValues(c, 'ocf', 1)) return null;
  const f = find.cash({ profit: valuesOf(c, 'net_income'), ocf: valuesOf(c, 'ocf'), unit: i.periodType === 'ANNUAL' ? 'years' : 'quarters' });
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={i.subtitleAs ?? say(f.detail ?? 'Net profit beside cash from operations.')} source={c.source} table={tableOf(i, 'net profit and cash from operations', c, 'currency')} note="Profit is an accounting figure. When the line stays below the bars for years, find out where the money went.">
      <Combo label={`${i.name}, net profit and cash from operations ${noun(i.periodType)}`} periods={c.periods} bars={[c.series[0]!]} line={c.series[1]!} unit="currency" currency={c.currency} height={i.height ?? 280} />
    </ChartFrame>
  );
}

export function FlowChart(i: ChartInput & { lender?: boolean }) {
  const l = i.lines[0];
  if (!l || (l.currency !== 'INR' && l.currency !== 'USD')) return null;
  const currency = l.currency;
  const f = find.flow({ revenue: l.values.revenue, profit: l.values.netIncome, currency, lender: i.lender });
  const built = buildFlow(flowInput(l.values));
  if ('reason' in built) return <Empty i={i} title="Where did the money go?" why={built.reason} />;
  const when = `${i.periodType === 'ANNUAL' ? 'Year' : 'Quarter'} to ${formatPeriod(l.periodEnd)}`;
  const what = `${i.name}, ${i.lender ? 'revenue' : 'sales'} to profit, ${when.toLowerCase().replace(/ to (\w)/, (_, m: string) => ` to ${m.toUpperCase()}`)}`;
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={`${when}. The thicker the band, the more money.`} table={flowTable(what, built.flow, currency)} source={{ name: l.provenance.source, url: l.provenance.sourceUrl, asOf: l.periodEnd }} note={built.flow.notes.join(' ') || undefined}>
      <MoneyFlow label={what} flow={built.flow} currency={currency} height={i.height ?? 340} />
    </ChartFrame>
  );
}

export function ReturnsChart(i: ChartInput) {
  const all = asTwelveMonths(pick(i.metrics, ['roce', 'roe'], i.periodType, limitFor(i.metrics, 'roe', i.periodType)), i.periodType);
  const c = { ...all, series: all.series.filter((s) => s.values.some((v) => v !== null)) };
  if (c.series.length === 0) return null;
  const last = (k: string) => valuesOf(c, k).at(-1) ?? null;
  const money: CurrencyCode = i.lines[0]?.currency === 'USD' ? 'USD' : 'INR';
  const f = find.returns({ roce: last('roce'), roe: last('roe'), currency: money, quarterly: i.periodType === 'QUARTER' });
  const roe = last('roe');
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={i.subtitleAs ?? say(f.detail, i.periodType === 'QUARTER' ? 'Each point covers the 12 months to that quarter.' : null)} source={c.source} table={tableOf(i, 'returns', c, 'percent')}
      note={roe !== null && roe > 60 && roe > 1.5 * (last('roce') ?? 0) ? 'A very high ROE often means that little shareholders’ money is left on the books, for example after buying back shares.' : undefined}>
      <LineArea label={`${i.name}, return on capital ${noun(i.periodType)}`} {...c} unit="percent" height={260} />
    </ChartFrame>
  );
}

/** Debt against equity over time where it is reported. Otherwise, who paid for what the company owns. */
export function DebtChart(i: ChartInput) {
  const c = pick(i.metrics, ['debt_to_equity'], i.periodType, limitFor(i.metrics, 'debt_to_equity', i.periodType));
  if (hasValues(c, 'debt_to_equity', 3) && valuesOf(c, 'debt_to_equity').at(-1) !== null) {
    const f = find.debt({ ratio: valuesOf(c, 'debt_to_equity'), periods: c.periods });
    return (
      <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={i.subtitleAs ?? say(f.detail)} source={c.source} table={tableOf(i, 'debt to equity', c, 'ratio')}>
        <LineArea label={`${i.name}, debt to equity ${noun(i.periodType)}`} {...c} unit="ratio" area height={260} />
      </ChartFrame>
    );
  }
  return <FundingChart {...i} />;
}

export function FundingChart(i: ChartInput) {
  const l = i.lines[0];
  if (!l || (l.currency !== 'INR' && l.currency !== 'USD')) return null;
  const { shareholdersEquity: own, minorityInterest: minority, totalLiabilities: owed, deposits, borrowings, totalDebt } = l.values;
  if (own === null || owed === null) return null;
  const known = deposits ?? 0, loans = (deposits === null ? totalDebt : borrowings) ?? null;
  const rest = owed - known - (loans ?? 0);
  const parts = [
    { name: 'Shareholders’ money', value: own, color: 3 as const },
    ...(minority ? [{ name: 'Owners of part of its subsidiaries', value: minority, color: 5 as const }] : []),
    ...(deposits === null ? [] : [{ name: 'Deposits', value: deposits, color: 6 as const }]),
    ...(loans === null ? [] : [{ name: 'Borrowing', value: loans, color: 7 as const }]),
    { name: loans === null ? (deposits === null ? 'Everything it owes' : 'Everything else it owes') : 'Other bills and dues', value: rest > 0 ? rest : null, color: 4 as const },
  ];
  const total = parts.reduce((a, p) => a + (p.value ?? 0), 0);
  const title = total > 0 && own > 0 ? `Shareholders paid for ${formatPercent((100 * own) / total, { digits: 0 })} of what ${i.name} owns` : `Who paid for what ${i.name} owns?`;
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={title} subtitle={`Balance sheet at the end of ${formatPeriod(l.periodEnd)}.`} source={{ name: l.provenance.source, url: l.provenance.sourceUrl, asOf: l.periodEnd }} table={partsTable(caption(i, 'who funds it'), parts, 'currency', l.currency)}
      note={loans === null ? 'The data we read does not list borrowing on its own line, so it is inside the last part.' : undefined}>
      <SegmentBar label={`How ${i.name} is funded`} segments={parts} unit="currency" currency={l.currency} />
    </ChartFrame>
  );
}

/* ---------- Lenders ---------- */
export function InterestChart(i: ChartInput) {
  const rows = [lineMetric(i.lines, 'interestIncome', 'Interest earned', ''), lineMetric(i.lines, 'interestExpense', 'Interest paid', ''), lineMetric(i.lines, 'netInterestIncome', 'Net interest income', '')];
  const c = pick(rows, rows.map((r) => r.definition.key), i.periodType, limitFor(rows, 'interestIncome', i.periodType));
  if (!hasValues(c, 'interestIncome', 1)) return null;
  const at = (k: string) => valuesOf(c, k).at(-1) ?? null;
  const f = find.interest({ earned: at('interestIncome'), kept: at('netInterestIncome'), currency: codeOf(c) });
  const [earned, paid, kept] = ['interestIncome', 'interestExpense', 'netInterestIncome'].map((k) => c.series.find((s) => s.id === k)!) as [Series, Series, Series];
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={i.subtitleAs ?? say(f.detail)} source={c.source} table={tableOf(i, 'interest earned and paid', c, 'currency')} note={say(i.mergerNote)}>
      <Combo label={`${i.name}, interest earned, paid and kept ${noun(i.periodType)}`} periods={c.periods} bars={[earned, paid]} line={kept} unit="currency" currency={c.currency} height={300} />
    </ChartFrame>
  );
}

export function DepositChart(i: ChartInput) {
  const parts = [lineMetric(i.lines, 'casaDeposits', 'Current and savings accounts', ''), lineMetric(i.lines, 'otherDeposits', 'Fixed deposits', '', null, otherDeposits)];
  const split = pick(parts, ['casaDeposits', 'otherDeposits'], i.periodType, 8);
  const whole = pick([lineMetric(i.lines, 'deposits', 'Deposits', '')], ['deposits'], i.periodType, i.periodType === 'ANNUAL' ? 8 : 13);
  if (!hasValues(whole, 'deposits', 1)) return null;
  const casa = pick(i.metrics, ['casa'], i.periodType, 8);
  const parted = hasValues(split, 'casaDeposits');
  const c = parted ? split : whole;
  const f = find.deposits({ total: valuesOf(whole, 'deposits'), lowCost: valuesOf(casa, 'casa'), periods: whole.periods });
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={i.subtitleAs ?? say(parted ? f.detail : 'Money customers keep with the bank, at the end of each period.')} source={c.source} table={tableOf(i, 'deposits', c, 'currency')}
      note={say(parted ? 'Current and savings accounts cost a bank little. Fixed deposits pay customers more.' : null, i.mergerNote)}>
      <BarSeries label={`${i.name}, deposits ${noun(i.periodType)}`} {...c} mode={parted ? 'stacked' : 'grouped'} unit="currency" height={i.height ?? 300} />
    </ChartFrame>
  );
}

export function LendingChart(i: ChartInput) {
  const item = loanItem(i.lines);
  const rows = [lineMetric(i.lines, 'deposits', 'Deposits', ''), lineMetric(i.lines, 'loans' as 'netAdvances', item === 'grossAdvances' ? 'Loans' : 'Loans, after money set aside', '', null, (l) => l.values[item])];
  const c = withBreaks(pick(rows, ['deposits', 'loans'], i.periodType, i.periodType === 'ANNUAL' ? 8 : 13), i.lines, 'loans', item);
  if (!hasValues(c, 'loans', 1) || !hasValues(c, 'deposits', 1)) return null;
  const f = find.lending({ loans: valuesOf(c, 'loans').at(-1) ?? null, deposits: valuesOf(c, 'deposits').at(-1) ?? null, currency: codeOf(c) });
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={i.subtitleAs ?? say(f.detail ?? 'Loans against deposits, at the end of each period.')} source={c.source} table={tableOf(i, 'loans and deposits', c, 'currency')} note={say(c.series.some((s) => s.breaks?.some((at) => s.values.slice(0, at).some((v) => v !== null))) ? 'The line for loans breaks where the figure started to be defined differently.' : null, i.mergerNote)}>
      <LineArea label={`${i.name}, loans and deposits ${noun(i.periodType)}`} {...c} unit="currency" height={280} />
    </ChartFrame>
  );
}

export function BadLoanChart(i: ChartInput) {
  const c = pick(i.metrics, ['gross_npa'], i.periodType);
  if (!hasValues(c, 'gross_npa')) return null;
  const f = find.badLoans(valuesOf(c, 'gross_npa'));
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={i.subtitleAs ?? say(f.detail)} source={c.source} table={tableOf(i, 'gross bad loans', c, 'percent')}>
      <LineArea label={`${i.name}, gross bad loans ${noun(i.periodType)}`} {...c} unit="percent" area height={260} />
    </ChartFrame>
  );
}

/** The year in which shareholders' money at least doubled. A merger paid in shares does that, and ROE drops with it. */
function equityJump(lines: readonly StatementLines[]): string | undefined {
  const at = lines.findIndex((l, k) => { const before = lines[k + 1]?.values.shareholdersEquity, now = l.values.shareholdersEquity; return before != null && now !== null && before > 0 && now >= 2 * before; });
  const [now, before] = [lines[at], lines[at + 1]];
  if (!now || !before) return undefined;
  const show = (l: StatementLines) => amount(l.values.shareholdersEquity, 'currency', l.currency === 'USD' ? 'USD' : 'INR');
  return `Shareholders’ money went from ${show(before)} to ${show(now)} in the year to ${formatPeriod(now.periodEnd)}, the year of the merger. Profit is now divided by a much larger amount.`;
}
/** Two strips, because the two returns are more than ten times apart and one scale would flatten the smaller. */
export function BankReturnsChart(i: ChartInput) {
  const limit = limitFor(i.metrics, 'roe', i.periodType);
  const both = asTwelveMonths(pick(i.metrics, ['roe', 'roa'], i.periodType, limit), i.periodType);
  if (!hasValues(both, 'roe', 1)) return null;
  const f = find.returns({ roce: null, roe: valuesOf(both, 'roe').at(-1) ?? null, currency: i.lines[0]?.currency === 'USD' ? 'USD' : 'INR', quarterly: i.periodType === 'QUARTER' });
  const only = (id: string) => ({ ...both, series: both.series.filter((s) => s.id === id).map((s) => ({ ...s, color: COLORS[id] })) });
  return (
    <ChartFrame className={i.className} headingLevel={i.headingLevel} title={i.titleAs ?? f.title} subtitle={say('Return on shareholders’ money (ROE), and on everything the bank owns (ROA).', i.periodType === 'QUARTER' ? 'Each point covers the 12 months to that quarter.' : null)} source={both.source} table={tableOf(i, 'returns', both, 'percent')} note={i.mergerNote ? equityJump(i.lines) : undefined}>
      <LineArea label={`${i.name}, return on equity ${noun(i.periodType)}`} {...only('roe')} unit="percent" height={150} />
      <div className="mt-6"><LineArea label={`${i.name}, return on assets ${noun(i.periodType)}`} {...only('roa')} unit="percent" height={100} /></div>
    </ChartFrame>
  );
}
