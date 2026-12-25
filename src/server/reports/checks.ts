import type { LineItem, StatementItems } from '../../contracts/metrics.ts';
import type { ReadRow, ReadTable, ReportCheck } from '../../contracts/report.ts';
import { isNumber, sumMoney } from '../finance/decimal.ts';
import { checkIntegrity, checkPeriodSequence } from '../finance/integrity.ts';
import type { Accounts } from './figures.ts';
import { lineName, yearLabel } from './names.ts';
import { plainLabel } from './read/lines.ts';

/** What a careful reader would check with a calculator. Every result is shown, passed or failed. Pure. */
export interface OtherReport { title: string; basis: Accounts['basis']; end: string; items: StatementItems }

const places = (texts: readonly string[]) => Math.max(0, ...texts.map((t) => /\.(\d+)/.exec(t)?.[1].length ?? 0));
/** Lines that are the sum of rows above them. "Total outstanding dues of small enterprises" is a name, not a sum. */
const SUM = /^(?:sub-? ?)?total\b(?! outstanding)|^equity attributable to (?:the )?(?:owners|equity)/;
const SUM_INCOME = /^total (?:income|revenue from operations|expenses?|expenditure|tax expenses?)$|^total$/;
const SUM_CASH = /^net cash\b.*activities$|^(?:operating|cash) (?:profit|loss|flows?)?.*before (?:changes in )?working capital|^cash (?:flows? )?(?:generated|used) (?:from|in) operations$|^net (?:increase|decrease|\(decrease\)|change)\b.*cash|^cash and cash equivalents.*(?:end of|closing|as at (?:31|march 31))/;
const SUMS = { balance: SUM, income: SUM_INCOME, cash: SUM_CASH } as const;
const MOST_ROWS = 40;

function sumsIn(t: ReadTable, i: number): { right: number; wrong: ReadRow[] } {
  let open: number[] = [];
  /** How many of `open` were there when the last sum was reached. */
  let settled = 0;
  const digits = places(t.rows.map((r) => r.cells[i]?.text ?? ''));
  const wrong: ReadRow[] = [];
  let right = 0;
  for (const r of t.rows) {
    const v = r.cells[i]?.value ?? null;
    if (v === null) continue;
    const name = plainLabel(r.label);
    // A sum can be printed without a name. When it is one, the rows above it are counted once, in it.
    const unnamed = name === '';
    if ((SUMS[t.kind].test(name) || unnamed) && open.length) {
      let sum = 0, found = -1;
      for (let k = 1; k <= Math.min(open.length, MOST_ROWS); k += 1) {
        sum = sumMoney([sum, open[open.length - k]]);
        // Each row was rounded on its own, so a sum may be off by half a unit for every row in it.
        if (Math.abs(sum - v) <= ((k + 1) / 2) * 10 ** -digits + 1e-9) { found = k; break; }
      }
      if (found > 0) { right += 1; open.splice(open.length - found, found); } else if (!unnamed) {
        // Rows since the last sum most likely belong to this one, so one mistake is not reported again by every sum after it.
        wrong.push(r);
        open = open.slice(0, settled);
      }
      if (found > 0 || !unnamed) settled = open.length + 1;
    }
    open.push(v);
  }
  return { right, wrong };
}

const KIND = { balance: 'balance sheet', income: 'profit and loss', cash: 'cash flow' } as const;
/** `parts` must give `total`. Skipped when a part is missing: a gap is not an error. */
function adds(a: Accounts, end: string, label: string, total: LineItem, parts: [LineItem, 1 | -1][], optional: LineItem[] = []): ReportCheck[] {
  const items = a.items.get(end)!, t = items[total], values = parts.map(([k, sign]) => { const v = items[k]; return isNumber(v) ? sign * v : null; });
  if (!isNumber(t) || values.some((v) => v === null)) return [];
  const sum = sumMoney([...values.filter((v) => v !== null), ...optional.flatMap((k) => items[k] ?? [])]);
  const unit = Math.max(1, ...a.tables.map((x) => (x.unit?.factor ?? 1) * 10 ** -places(x.rows.flatMap((r) => r.cells.map((c) => c?.text ?? '')))));
  const ok = Math.abs(sum - t) <= unit * (parts.length + optional.length + 2);
  const rowIds = [total, ...parts.map(([k]) => k), ...optional].flatMap((k) => a.mapping.find((m) => m.item === k)?.sources.map((s) => s.rowId) ?? []);
  return [{ label: `${label}, ${yearLabel(end)}`, status: ok ? 'PASSED' : 'FAILED', detail: ok ? null : `${lineName(total).label} differs from the sum of its parts. Compare these rows with the page.`, rowIds: ok ? [] : rowIds }];
}

const RULES: Record<string, string> = {
  impossible_sign: 'An amount that cannot be below zero is', impossible_value: 'An amount that cannot be zero is', balance_sheet_identity: 'Assets do not equal liabilities plus shareholders’ money', gross_profit_identity: 'Gross profit does not fit sales and their cost', net_interest_income_identity: 'Net interest does not fit interest earned and paid',
  unit_scale_jump: 'Most amounts moved about a hundred times or more in a year. The unit, such as lakh or crore, may be wrong', currency_change: 'The currency changed', fiscal_year_change: 'The two years are not twelve months apart',
};
const said = (rule: string) => RULES[rule] ?? 'One amount is larger than the amount it is part of';

export function checksOf(a: Accounts, others: readonly OtherReport[] = []): ReportCheck[] {
  const out: ReportCheck[] = [];
  for (const t of a.tables) {
    if (!t.unit) out.push({ label: `Unit of the ${KIND[t.kind]}`, status: 'FAILED', detail: 'The page does not say if amounts are in lakh, crore or another unit. Until you choose one, its figures are left empty.', rowIds: [] });
    let right = 0;
    t.periods.forEach((p, i) => {
      const sums = sumsIn(t, i);
      right += sums.right;
      for (const r of sums.wrong) out.push({ label: `“${r.label}”, ${yearLabel(p.end)}`, status: 'FAILED', detail: `The rows we read above it do not add up to ${r.cells[i]!.text}. A row may be missing or misread.`, rowIds: [r.id] });
      const unread = t.rows.filter((r) => r.cells[i] && r.cells[i]!.value === null && a.mapping.some((m) => m.sources.some((s) => s.rowId === r.id)));
      for (const r of unread) out.push({ label: `“${r.label}”, ${yearLabel(p.end)}`, status: 'FAILED', detail: `We could not read “${r.cells[i]!.text}” as a number.`, rowIds: [r.id] });
    });
    if (right) out.push({ label: `Printed totals in the ${KIND[t.kind]} add up (${right})`, status: 'PASSED', detail: null, rowIds: [] });
  }
  for (const { end } of a.periods) {
    const items = a.items.get(end)!;
    out.push(
      ...adds(a, end, 'Assets equal liabilities plus shareholders’ money', 'totalAssets', [['totalLiabilities', 1], ['shareholdersEquity', 1]], ['minorityInterest']),
      ...(a.tables.some((t) => t.rows.some((r) => /share of|discontinued/.test(plainLabel(r.label)))) || a.mapping.find((m) => m.item === 'netIncome')?.sources.length !== 1 ? [] : profitAfterTax(a, end)),
    );
    // The first test above is stricter than the general one.
    for (const issue of checkIntegrity(items)) if (issue.rule !== 'balance_sheet_identity' || !isNumber(items.totalLiabilities)) out.push({ label: `${said(issue.rule)}, ${yearLabel(end)}`, status: 'FAILED', detail: plainIssue(issue.detail), rowIds: [] });
  }
  const sequence = checkPeriodSequence(a.periods.map((p) => ({ id: p.end, basis: a.basis, periodType: 'ANNUAL', periodEnd: p.end, currency: a.currency, items: a.items.get(p.end)! })));
  for (const s of sequence) out.push({ label: `${said(s.rule)}, ${yearLabel(s.periodEnd)}`, status: 'FAILED', detail: null, rowIds: [] });
  return [...out, ...compareWith(a, others)];
}
const plainIssue = (detail: string) => detail.replace(/\b([a-z]+[A-Z]\w*|revenue|depreciation|inventory|securities|deposits|borrowings|provisions|eps)\b/g, (k) => lineName(k as LineItem).label);

/** Profit before tax less tax gives the profit for the year, before minority owners get their share. */
function profitAfterTax(a: Accounts, end: string): ReportCheck[] {
  const income = a.tables.find((t) => t.kind === 'income'), at = income?.periods.findIndex((p) => p.end === end) ?? -1;
  const row = income?.rows.find((r) => /^(?:net )?profit(?: ?\/? ?\(loss\))? (?:for the year|after tax)\b/.test(plainLabel(r.label)) && !/attributable|before/.test(plainLabel(r.label))), printed = row?.cells[at]?.value;
  const { pretaxIncome: before, taxExpense: tax } = a.items.get(end)!;
  if (!income?.unit || !row || !isNumber(printed) || !isNumber(before) || !isNumber(tax)) return [];
  const ok = Math.abs(sumMoney([before, -tax]) - printed * income.unit.factor) <= income.unit.factor * 10 ** -places([row.cells[at]!.text]) * 2;
  return [{ label: `Profit before tax less tax gives the profit for the year, ${yearLabel(end)}`, status: ok ? 'PASSED' : 'FAILED', detail: ok ? null : 'Compare these rows with the page. An item in between, such as a discontinued business, can also explain it.', rowIds: ok ? [] : [row.id, ...(['pretaxIncome', 'taxExpense'] as const).flatMap((k) => a.mapping.find((m) => m.item === k)?.sources.map((s) => s.rowId) ?? [])] }];
}

/** The same year in another report the person confirmed. A difference is often a restatement, and worth knowing. */
function compareWith(a: Accounts, others: readonly OtherReport[]): ReportCheck[] {
  return others.filter((o) => o.basis === a.basis && a.items.has(o.end)).flatMap((o): ReportCheck[] => {
    const mine = a.items.get(o.end)!;
    const both = (Object.keys(o.items) as LineItem[]).filter((k) => isNumber(o.items[k]) && isNumber(mine[k]));
    // Half a percent covers one report in lakh and the other in crore.
    const differ = both.filter((k) => Math.abs(mine[k]! - o.items[k]!) > Math.max(Math.abs(o.items[k]!) * 0.005, k === 'eps' ? 0.01 : 1));
    if (!both.length) return [];
    const why = differ.length === 1 && differ[0] === 'eps' && both.includes('netIncome') ? 'Profit is the same, so the number of shares changed, for example by a bonus issue or a split.' : 'The company may have restated the year.';
    return [{ label: `${yearLabel(o.end)} agrees with “${o.title}”`, status: differ.length ? 'FAILED' : 'PASSED', detail: differ.length ? `Different: ${differ.map((k) => lineName(k).label).join(', ')}. ${why} The newer report is used.` : null, rowIds: differ.flatMap((k) => a.mapping.find((m) => m.item === k)?.sources.map((s) => s.rowId) ?? []) }];
  });
}
