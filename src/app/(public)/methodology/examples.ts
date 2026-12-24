/**
 * Worked examples: which real figures go into each formula. Pure. The answer shown is always the one the finance
 * engine stored; nothing is worked out here, so the page cannot disagree with the company page.
 */
import { formatByUnit, formatPeriod, type CurrencyCode, type UnitKind } from '../../../lib/format.ts';

export interface ExampleLine { periodEnd: string; currency: string; values: Partial<Record<string, number | null>>; source: string; sourceUrl: string | null }
export interface ExampleCompany {
  name: string; href: string;
  /** Newest first, one per year. */
  lines: readonly ExampleLine[];
  metrics: readonly { key: string; periodEnd: string; value: number | null }[];
}
export type Tone = 'revenue' | 'profit' | 'cash' | 'subject' | 'other';
export interface Bar { label: string; value: number; tone: Tone }
export interface Spec {
  key: string;
  question: string;
  /** What the answer does and does not tell you. */
  tells: string;
  misses: string;
  unit: UnitKind;
  inputs: (now: ExampleLine, before: ExampleLine | null) => { bars: Bar[]; sum: (money: (v: number) => string) => string } | null;
}
export interface Example { spec: Spec; company: Pick<ExampleCompany, 'name' | 'href'>; currency: CurrencyCode; period: string; bars: Bar[]; sum: string; result: string; source: string; sourceUrl: string | null }

const read = (l: ExampleLine | null, key: string): number | null => l?.values[key] ?? null;
/** Every item, or nothing. A figure that is not above zero cannot be drawn or divided by here. */
function need(...values: (number | null)[]): number[] | null {
  return values.every((v): v is number => v !== null && v > 0) ? (values as number[]) : null;
}

/** "part ÷ whole", drawn as the whole and then the part of it. */
const share = (part: string, partLabel: string, tone: Tone, whole: string, wholeLabel: string, wholeTone: Tone): Spec['inputs'] => (now) => {
  const v = need(read(now, part), read(now, whole));
  return v && { bars: [{ label: wholeLabel, value: v[1]!, tone: wholeTone }, { label: partLabel, value: v[0]!, tone }], sum: (m) => `${m(v[0]!)} ÷ ${m(v[1]!)}` };
};

export const SPECS: readonly Spec[] = [
  { key: 'revenue_growth_yoy', question: 'Is the business selling more?', unit: 'percent',
    tells: 'Whether sales rose or fell against the year before.', misses: 'Why. A price rise, a bought-up business or a currency move can all look like growth.',
    inputs: (now, before) => {
      const v = need(read(before, 'revenue'), read(now, 'revenue'));
      return v && { bars: [{ label: 'Revenue a year earlier', value: v[0]!, tone: 'other' }, { label: 'Revenue this year', value: v[1]!, tone: 'revenue' }], sum: (m) => `(${m(v[1]!)} − ${m(v[0]!)}) ÷ ${m(v[0]!)}` };
    } },
  { key: 'net_margin', question: 'How much of each sale is kept?', unit: 'percent',
    tells: 'The profit left from each 100 of revenue after every cost and tax.', misses: 'Whether that profit will last. A one-off gain can lift a single year.',
    inputs: share('netIncome', 'Net profit', 'profit', 'revenue', 'Revenue', 'revenue') },
  { key: 'operating_margin', question: 'How well does the core business pay?', unit: 'percent',
    tells: 'What running the business earns before interest and tax.', misses: 'Indian sites often show it before depreciation, which looks higher. Compare like with like.',
    inputs: share('ebit', 'Operating profit', 'profit', 'revenue', 'Revenue', 'revenue') },
  { key: 'ocf_to_net_income', question: 'Did the profit arrive as cash?', unit: 'ratio',
    tells: 'Cash earned for each 1 of reported profit. Well below 1 for years is worth a question.', misses: 'One year can swing with the timing of a few payments.',
    inputs: (now) => {
      const v = need(read(now, 'netIncome'), read(now, 'operatingCashFlow'));
      return v && { bars: [{ label: 'Net profit', value: v[0]!, tone: 'profit' }, { label: 'Cash from operations', value: v[1]!, tone: 'cash' }], sum: (m) => `${m(v[1]!)} ÷ ${m(v[0]!)}` };
    } },
  { key: 'fcf', question: 'What cash is left after investing?', unit: 'currency',
    tells: 'Money free for dividends, debt or growth.', misses: 'A company building for the future can show little here for good reasons.',
    inputs: (now) => {
      const capex = read(now, 'capex');
      const v = need(read(now, 'operatingCashFlow'), capex === null ? null : Math.abs(capex));
      return v && { bars: [{ label: 'Cash from operations', value: v[0]!, tone: 'cash' }, { label: 'Spent on plant and equipment', value: v[1]!, tone: 'other' }], sum: (m) => `${m(v[0]!)} − ${m(v[1]!)}` };
    } },
  { key: 'receivable_days', question: 'How long do customers take to pay?', unit: 'days',
    tells: 'A rising number can mean sales are being booked faster than money comes in.', misses: 'Normal levels differ widely by industry. Compare a company with itself first.',
    inputs: (now, before) => {
      const v = need(read(before, 'receivables'), read(now, 'receivables'), read(now, 'revenue'));
      return v && { bars: [{ label: 'Revenue this year', value: v[2]!, tone: 'revenue' }, { label: 'Owed by customers a year earlier', value: v[0]!, tone: 'other' }, { label: 'Owed by customers now', value: v[1]!, tone: 'other' }], sum: (m) => `365 × average of ${m(v[0]!)} and ${m(v[1]!)} ÷ ${m(v[2]!)}` };
    } },
  { key: 'roe', question: 'What do shareholders earn on their money?', unit: 'percent',
    tells: 'Yearly profit for each 100 that belongs to shareholders.', misses: 'Heavy borrowing raises it without making the business better.',
    inputs: (now, before) => {
      const v = need(read(before, 'shareholdersEquity'), read(now, 'shareholdersEquity'), read(now, 'netIncome'));
      return v && { bars: [{ label: 'Equity a year earlier', value: v[0]!, tone: 'other' }, { label: 'Equity now', value: v[1]!, tone: 'other' }, { label: 'Net profit', value: v[2]!, tone: 'profit' }], sum: (m) => `${m(v[2]!)} ÷ average of ${m(v[0]!)} and ${m(v[1]!)}` };
    } },
  { key: 'debt_to_equity', question: 'How much is borrowed?', unit: 'ratio',
    tells: 'Borrowing for each 1 of shareholders’ money.', misses: 'When the debt falls due, or what it costs.',
    inputs: share('totalDebt', 'Total debt', 'subject', 'shareholdersEquity', 'Shareholders’ equity', 'other') },
];

export const LENDER_SPECS: readonly Spec[] = [
  { key: 'gross_npa', question: 'How many loans have gone bad?', unit: 'percent',
    tells: 'The share of loans that have stopped being repaid.', misses: 'Loans already written off no longer appear, and stressed loans may not yet be counted.',
    inputs: share('grossNpaAmount', 'Bad loans', 'subject', 'grossAdvances', 'All loans', 'other') },
  { key: 'casa', question: 'How cheap is the bank’s money?', unit: 'percent',
    tells: 'The share of deposits in current and savings accounts, which pay little or no interest.', misses: 'What the other deposits cost, and how quickly the cheap ones can leave.',
    inputs: share('casaDeposits', 'Current and savings deposits', 'subject', 'deposits', 'All deposits', 'other') },
];

/** The first company, in the order given, that has both the inputs and the stored answer for the same year. */
export function buildExample(spec: Spec, companies: readonly ExampleCompany[]): Example | null {
  for (const company of companies) {
    const [now, previous] = company.lines;
    if (!now || (now.currency !== 'INR' && now.currency !== 'USD')) continue;
    const currency: CurrencyCode = now.currency;
    const gap = previous ? (Date.parse(now.periodEnd) - Date.parse(previous.periodEnd)) / 86_400_000 : 0;
    const before = previous && gap > 350 && gap < 380 && previous.currency === currency ? previous : null;
    const answer = company.metrics.find((m) => m.key === spec.key && m.periodEnd === now.periodEnd)?.value;
    const found = answer == null ? null : spec.inputs(now, before);
    if (answer == null || !found) continue;
    const money = (v: number) => formatByUnit(v, 'currency', currency);
    return { spec, company: { name: company.name, href: company.href }, currency, period: formatPeriod(now.periodEnd), bars: found.bars, sum: found.sum(money), result: formatByUnit(answer, spec.unit, currency), source: now.source, sourceUrl: now.sourceUrl };
  }
  return null;
}
