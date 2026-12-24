import type { EntityKind, LineItem, StatementItems } from '../../../contracts/metrics.ts';
import type { FinanceInput } from '../../../contracts/services.ts';
import type { StatementPeriod } from '../core/statements.ts';
import { isNumber, multiplyMoney, sumMoney } from '../decimal.ts';
import { daysBetween, type Entry, findNear, type Series, shiftMonths, toDate, toTime } from '../periods.ts';

const FLOWS: ReadonlySet<LineItem> = new Set([
  'revenue', 'costOfRevenue', 'grossProfit', 'sga', 'depreciation', 'ebit', 'ebitda', 'interestExpense', 'taxExpense', 'pretaxIncome',
  'netIncome', 'eps', 'operatingCashFlow', 'capex', 'interestIncome', 'netInterestIncome', 'provisions',
]);

/** Totals that follow exactly from two reported lines. These are definitions, not estimates. */
export const DERIVATIONS: Partial<Record<LineItem, { from: readonly [LineItem, LineItem]; sign: 1 | -1 }>> = {
  grossProfit: { from: ['revenue', 'costOfRevenue'], sign: -1 },
  costOfRevenue: { from: ['revenue', 'grossProfit'], sign: -1 },
  ebitda: { from: ['ebit', 'depreciation'], sign: 1 },
  netInterestIncome: { from: ['interestIncome', 'interestExpense'], sign: -1 },
};

function resolve(items: StatementItems, item: LineItem): { value: number; used: LineItem[] } | null {
  const reported = items[item];
  if (isNumber(reported)) return { value: reported, used: [item] };
  const rule = DERIVATIONS[item];
  if (!rule) return null;
  const [a, b] = [items[rule.from[0]], items[rule.from[1]]];
  return isNumber(a) && isNumber(b) ? { value: sumMoney([a, rule.sign * b]), used: [...rule.from] } : null;
}

interface Reading { value: number; missing: string[]; used: LineItem[]; ids: string[] }
const unread = (missing: string[]): Reading => ({ value: NaN, missing, used: [], ids: [] });
const agoPrefix = (years: number): string => (years === 0 ? '' : years === 1 ? 'prior.' : `${years}y-ago.`);

/** The close may be older than the statement date by a month, or newer by 18 months, before a multiple misleads. */
const PRICE_MAX_DAYS_BEFORE = 31;
const PRICE_MAX_DAYS_AFTER = 550;

/**
 * Reads statement items for one metric at one period, recording lineage and every gap as it goes.
 * A missing read returns NaN and is listed in `missing`; the runner discards the result if anything is missing,
 * so formulas stay plain arithmetic and cannot leak a partial answer.
 */
export class Calc {
  readonly missing = new Set<string>();
  readonly items = new Set<LineItem>();
  readonly statementIds = new Set<string>();
  readonly notes: string[] = [];
  private readonly entry: Entry;

  constructor(private readonly series: Series, index: number, readonly entityType: EntityKind, private readonly price: FinanceInput['price']) {
    this.entry = series.entries[index];
  }

  get currency(): string { return this.entry.period.currency; }
  private get isLatest(): boolean { return this.series.entries.at(-1) === this.entry; }

  fail(reason: string): number { this.missing.add(reason); return NaN; }

  /** Requires a value above zero. NaN means a read already failed and is already listed. */
  positive(value: number, label: string): number {
    return Number.isNaN(value) || value > 0 ? value : this.fail(`${label} above zero`);
  }

  /** The period's own figure: one year for annual rows, the single quarter for quarterly rows. */
  own(item: LineItem): number { return this.commit(this.readOne(this.entry, item, '')); }

  /** `own`, but an annual row must cover 12 months before it can be compared with the 12 months before that. */
  ownForGrowth(item: LineItem): number { return this.series.periodType === 'ANNUAL' ? this.year(item) : this.own(item); }

  /** The same period one year earlier: the prior year, or the same quarter last year. */
  ownYearAgo(item: LineItem): number {
    if (this.series.periodType === 'ANNUAL') return this.year(item, 1);
    const entry = this.entryAt(shiftMonths(this.entry.time, -12));
    return this.commit(typeof entry === 'string' ? unread([entry]) : this.readOne(entry, item, 'prior.'));
  }

  /** Twelve-month figure ending `ago` years before this period (trailing four quarters for quarterly rows); closing figure for balances. */
  year(item: LineItem, ago = 0): number { return this.commit(this.readYear(item, ago)); }

  /** Like `year`, but returns null instead of recording a gap. For inputs a formula can do without. */
  peek(item: LineItem, ago = 0): number | null {
    const r = this.readYear(item, ago);
    return r.missing.length ? null : r.value;
  }

  /** Mean of the closing balance and the balance a year earlier. */
  average(item: LineItem): number { return (this.year(item, 0) + this.year(item, 1)) / 2; }

  /** Adapter to the shape the textbook functions in core/ take. Every item asked for is required. */
  statement(items: readonly (LineItem & keyof StatementPeriod)[], ago = 0): StatementPeriod {
    const out: StatementPeriod = { periodEnd: toDate(shiftMonths(this.entry.time, -12 * ago)) };
    for (const item of items) out[item] = this.year(item, ago);
    return out;
  }

  /** Latest close x shares. Only the newest period has a matching price: we hold one close, not a price per past year-end. */
  marketCap(): number {
    const shares = this.positive(this.own('sharesOutstanding'), 'sharesOutstanding');
    if (!this.price || !isNumber(this.price.close) || this.price.close <= 0) return this.fail('price');
    if (!this.isLatest) return this.fail('price at this period end');
    const age = daysBetween(this.entry.time, toTime(this.price.date));
    if (!(age >= -PRICE_MAX_DAYS_BEFORE && age <= PRICE_MAX_DAYS_AFTER)) return this.fail('price and statement close enough in date');
    return multiplyMoney(this.price.close, shares);
  }

  private commit(r: Reading): number {
    r.missing.forEach((x) => this.missing.add(x));
    r.used.forEach((x) => this.items.add(x));
    r.ids.forEach((x) => this.statementIds.add(x));
    return r.value;
  }

  /** The comparable entry near a date, or the reason there is none. */
  private entryAt(time: number): Entry | string {
    const found = findNear(this.series, time);
    if (!found) return `${this.series.periodType === 'ANNUAL' ? 'annual' : 'quarterly'} statement ending ${toDate(time)}`;
    if (found.segment !== this.entry.segment) return `same currency and unit scale as ${toDate(found.time)}`;
    return found;
  }

  private readOne(entry: Entry, item: LineItem, prefix: string): Reading {
    const r = resolve(entry.period.items, item);
    return r ? { value: r.value, missing: [], used: r.used, ids: [entry.period.id] } : unread([`${prefix}${item}`]);
  }

  private readYear(item: LineItem, ago: number): Reading {
    const end = shiftMonths(this.entry.time, -12 * ago);
    const closing = ago === 0 ? this.entry : this.entryAt(end);
    if (typeof closing === 'string') return unread([closing]);
    const spansYear = FLOWS.has(item) || item === 'averageEarningAssets';
    if (!spansYear) return this.readOne(closing, item, agoPrefix(ago));
    if (this.series.periodType === 'ANNUAL') {
      return closing.regularLength
        ? this.readOne(closing, item, agoPrefix(ago))
        : unread([`12-month year ending ${toDate(closing.time)} (fiscal year changed)`]);
    }
    const quarters = [0, 3, 6, 9].map((back) => {
      const entry = back === 0 ? closing : this.entryAt(shiftMonths(end, -back));
      return typeof entry === 'string' ? unread([entry]) : this.readOne(entry, item, agoPrefix(ago));
    });
    const missing = quarters.flatMap((q) => q.missing);
    if (missing.length) return unread(missing);
    const total = sumMoney(quarters.map((q) => q.value));
    return {
      value: item === 'averageEarningAssets' ? total / 4 : total,
      missing: [], used: quarters.flatMap((q) => q.used), ids: quarters.flatMap((q) => q.ids),
    };
  }
}

export interface MetricFormula {
  version: string;
  /** Plain-text formula, mirrored in README.md. */
  formula: string;
  requires: readonly LineItem[];
  compute: (c: Calc) => number;
}
export type FormulaGroup = Readonly<Record<string, MetricFormula>>;
export const percent = (part: number, whole: number): number => (100 * part) / whole;
