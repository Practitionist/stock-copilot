import type { LineItem } from '../../../contracts/metrics.ts';
import type { EntityKind } from '../../../contracts/metrics.ts';
import type { LineMapping, LineSource, ReadRow, ReadTable, ReportStatement } from '../../../contracts/report.ts';
import { sumMoney } from '../../finance/decimal.ts';
import { MARKER } from './table.ts';

/**
 * Printed labels to our lines, by the wording of Schedule III of the Companies Act (Ind AS for companies and for
 * lenders) and of the Third Schedule of the Banking Regulation Act. No model is needed for any of these.
 */
export const plainLabel = (label: string): string => {
  let t = label.replace(/[‐‑–—]/g, '-').replace(/[’‘]/g, "'").trim();
  while (MARKER.test(t)) t = t.replace(MARKER, '');
  return t.toLowerCase().replace(/&/g, ' and ').replace(/iz(ation|ed)/g, 'is$1').replace(/\((?:refer|see)[^)]*\)|\(?(?:refer|see)\s+notes?\b.*$/g, ' ').replace(/\s*[[(][ivxa-g0-9\s\-+=±/&,]{1,40}[\])]/g, ' ').replace(/[:;.,*#]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-•·]+/, '').trim();
};

type Kind = Exclude<EntityKind, 'INSURER'>;
interface Found extends ReadRow { name: string; group: string; kind: ReportStatement }
/** Rows of one set of accounts, with the heading each stands under. */
class Statement {
  readonly rows: Found[];
  constructor(tables: readonly ReadTable[]) { this.rows = tables.flatMap((t) => t.rows.map((r, i) => ({ ...r, kind: t.kind, name: r.label ? plainLabel(r.label) : unnamedTotal(t, i), group: r.under.map(plainLabel).join(' > ') }))); }
  all(kind: ReportStatement, name: RegExp, group?: RegExp, not?: RegExp): Found[] { return this.rows.filter((r) => r.kind === kind && name.test(r.name) && (!group || group.test(r.group)) && !not?.test(`${r.group} > ${r.name}`)); }
  one(kind: ReportStatement, name: RegExp, group?: RegExp, not?: RegExp): Found | undefined { return this.all(kind, name, group, not)[0]; }
}
const SECTION = /^(?:non-? ?current|current) (?:assets|liabilities)$|^equity$/;
/** Do these rows give that one, in every column? Each was rounded on its own. */
function addUp(rows: readonly ReadRow[], total: ReadRow): boolean {
  return rows.length > 0 && total.cells.length > 0 && total.cells.every((c, i) => {
    const values = rows.map((r) => r.cells[i]?.value ?? 0), digits = Math.max(0, ...[...rows, total].map((r) => /\.(\d+)/.exec(r.cells[i]?.text ?? '')?.[1].length ?? 0));
    return c?.value != null && Math.abs(sumMoney([...values, -c.value])) <= ((rows.length + 1) / 2) * 10 ** -digits + 1e-9;
  });
}
/** Some companies print the sum of a section without a name. It gets one only when it is exactly the sum of the section above it, and the section ends there. */
function unnamedTotal(t: ReadTable, at: number): string {
  // "Financial liabilities" can have a sum of its own in the middle of "Current liabilities". Only another section or a named total, as the next row with a name, shows the end.
  const next = t.rows.slice(at + 1).find((r) => r.label), after = next?.under.map(plainLabel).filter((u) => SECTION.test(u)) ?? [];
  for (const section of t.rows[at].under.map(plainLabel).filter((u) => SECTION.test(u))) {
    if (next && !/^(?:grand )?total(?: assets| equity| liabilities| (?:equity|capital|liabilities) and (?:liabilities|equity))?$/.test(plainLabel(next.label)) && (after.length === 0 || after.includes(section))) continue;
    let from = at;
    while (from > 0 && t.rows[from - 1].under.some((u) => plainLabel(u) === section)) from -= 1;
    if (addUp(t.rows.slice(from, at), t.rows[at])) return `total ${section}`;
  }
  return '';
}
const plus = (...rows: (Found | undefined)[]): LineSource[] => rows.flatMap((r) => (r ? [{ rowId: r.id, sign: 1 as const }] : []));
const minus = (...rows: (Found | undefined)[]): LineSource[] => plus(...rows).map((s) => ({ ...s, sign: -1 }));
/** Every part, or nothing: a sum with a hole in it is a wrong number. */
const whole = (parts: readonly (Found | undefined)[], sources: LineSource[]): LineSource[] => (parts.every(Boolean) ? sources : []);

const NCL = /non-? ?current liabilities/, CA = /(?<!non-? ?)\bcurrent assets/, CL = /(?<!non-? ?)\bcurrent liabilities/;
const MINORITY = /^(?:non-? ?controlling|minority) interests?$/, SHARED_OUT = /(?:profit|loss).*attributable/;
const PROFIT = /^(?:net )?(?:profit|\(?loss\)?)(?:[ /]*\(?(?:and )?loss\)?)?(?: after tax)? for the (?:year|period)(?: from continuing (?:and discontinued )?operations)?$|^(?:net )?profit after tax$|^profit for the year after tax$/;
const NOT_PROFIT = /comprehensive|before|discontinued/;

function basicEps(s: Statement): LineSource[] {
  const row = s.one('income', /^(?:-\s*)?basic(?: and diluted)?\b(?!.*diluted eps)/, /earnings? per|per (?:equity )?share|\beps\b/) ?? s.one('income', /(?:earnings? per|\beps\b).*\bbasic\b|^basic (?:and diluted )?(?:earnings|eps)/);
  return plus(row);
}
function equity(s: Statement): LineSource[] {
  const owners = s.one('balance', /^(?:total )?equity attributable to|^total (?:equity )?attributable to (?:the )?(?:owners|equity|share)|^total shareholders'? funds$/);
  if (owners) return plus(owners);
  const minority = s.one('balance', MINORITY);
  const total = s.one('balance', /^total equity$/);
  if (total && !minority) return plus(total);
  const parts = [s.one('balance', /^(?:equity )?share capital$|^equity capital$/), s.one('balance', /^other equity$|^reserves and surplus$/)];
  return whole(parts, plus(...parts, ...s.all('balance', /^instruments entirely equity in nature$/)));
}
const cashItems = (s: Statement, purchase: RegExp): [LineItem, LineSource[]][] => [
  // The last one: "before tax" and "before working capital changes" come first.
  ['operatingCashFlow', plus(s.all('cash', /^(?:net )?cash (?:flows? )?.*\boperating activities$|^(?:net )?cash (?:flows? )?(?:generated )?(?:from|used).*\boperations$/, undefined, /before|investing activities >|financing activities >/).filter((r) => /net|activities/.test(r.name)).at(-1))],
  ['capex', plus(...s.all('cash', purchase, /investing/, /proceeds|sale of|disposal of(?! ).*receipt/))],
];
const PROPERTY = /^(?:purchase|payments?|acquisition|expenditure|additions?|capital expenditure|investment in)\b.*(?:property|plant|fixed assets|capital work|tangible)|^capital expenditure/;

function general(s: Statement): [LineItem, LineSource[]][] {
  const revenue = s.one('income', /^total revenue(?:s)? from operations(?: net)?$/) ?? s.one('income', /^(?:net )?revenues?(?: from operations| from contracts with customers)?(?: net)?$/) ?? s.one('income', /^total (?:operating )?revenue$/, undefined, /other income/);
  // Printed only in parts, it is their sum, if with other income they give the printed total.
  const inParts = revenue ? [] : s.all('income', /^(?:revenues? from )?(?:the )?sales? of (?:products?|services?|goods|traded goods)\b|^revenues? from (?:services|products)$|^other operating (?:revenues?|income)$/, /revenues? from operations|income from operations/);
  const allIncome = s.one('income', /^total (?:income|revenue)$/), otherIncome = s.one('income', /^other income$/);
  const earned = revenue ? plus(revenue) : allIncome && otherIncome && addUp([...inParts, otherIncome], allIncome) ? plus(...inParts) : [];
  const expenses = s.one('income', /^total expenses?$|^total expenditure$/), finance = s.one('income', /^finance costs?$|^interest expenses?$|^finance expenses?$/), depreciation = s.one('income', /^depreciation\b.*(?:expenses?|amortisation|impairment)?$/);
  // Below the total of expenses stands what is not in it: some companies first show profit before interest and depreciation.
  const below = (r: Found | undefined) => Boolean(r && expenses && s.rows.indexOf(r) > s.rows.indexOf(expenses));
  const before = s.all('income', /^(?:\(?(?:profit|loss)\)?(?:[ /]*\(?(?:and )?loss\)?)?) before (?:(?:exceptional items|share of).* )?(?:income )?tax(?:es|ation)?\b/, undefined, /comprehensive/);
  const pretax = before.filter((r) => !/exceptional|share of/.test(r.name)).at(-1) ?? before.at(-1);
  const longTerm = s.all('balance', /^(?:long-? ?term )?borrowings$/, NCL), shortTerm = s.all('balance', /^(?:short-? ?term )?borrowings$|^current maturities of (?:long-? ?term|non-? ?current) (?:borrowings|debt)$/, CL);
  // A "Borrowings" row that stands under no known heading could be either kind, so then neither debt is stated.
  const placed = s.all('balance', /^(?:long-? ?term |short-? ?term )?borrowings$/).length === longTerm.length + shortTerm.filter((r) => /borrowings$/.test(r.name) && !/^current mat/.test(r.name)).length;
  const currentLiabilities = s.one('balance', /^(?:sub-? ?)?total -? ?(?:of )?current liabilities$/), otherLiabilities = s.one('balance', /^(?:sub-? ?)?total -? ?(?:of )?non-? ?current liabilities$/);
  const allLiabilities = s.one('balance', /^total liabilities$/);
  return [
    ['revenue', earned], ['costOfRevenue', plus(s.one('income', /^cost of (?:sales|revenues?|goods sold)$/))], ['grossProfit', plus(s.one('income', /^gross (?:profit|margin)$/))],
    ['depreciation', plus(depreciation)], ['interestExpense', plus(finance)],
    // Operating profit as the rest of the product means it: before interest and other income.
    ['ebit', s.one('income', /^operating profit$|^profit from operating activities$|^results from operating activities$/) ? plus(s.one('income', /^operating profit$|^profit from operating activities$|^results from operating activities$/)) : below(finance) && !depreciation ? [] : earned.length && expenses ? [...earned, ...minus(expenses), ...(below(finance) ? [] : plus(finance)), ...(below(depreciation) ? minus(depreciation) : [])] : []],
    ['pretaxIncome', plus(pretax)], ...taxAndProfit(s), ['eps', basicEps(s)],
    ['receivables', plus(...s.all('balance', /^trade receivables\b(?!.*(?:considered|credit impaired))/), ...s.all('balance', /^-? ?(?:billed|unbilled)$/, /trade receivables$/))], ['inventory', plus(s.one('balance', /^inventor(?:y|ies)$/))], ['currentAssets', plus(s.one('balance', /^(?:sub-? ?)?total -? ?(?:of )?current assets$/))],
    ['ppeNet', plus(s.one('balance', /^property,? ?plant and equipment(?: net)?$|^tangible assets$/))], ['cashAndEquivalents', plus(s.one('balance', /^cash and cash equivalents?$/, CA) ?? s.one('balance', /^cash and cash equivalents?$/))],
    ['totalAssets', totalAssets(s)], ['currentLiabilities', plus(currentLiabilities)],
    ['totalLiabilities', allLiabilities ? plus(allLiabilities) : whole([currentLiabilities, otherLiabilities], plus(otherLiabilities, currentLiabilities))],
    ['longTermDebt', placed ? plus(...longTerm) : []], ['totalDebt', placed ? plus(...longTerm, ...shortTerm) : []],
    ['shareholdersEquity', equity(s)], ['minorityInterest', plus(s.one('balance', MINORITY))],
    ...cashItems(s, PROPERTY),
  ];
}

function taxAndProfit(s: Statement): [LineItem, LineSource[]][] {
  const total = s.one('income', /^(?:total )?(?:income )?tax expenses?(?: ?\/? ?\(?(?:credit|benefit)\)?)?$|^total tax(?:es)?(?: expenses?)?$|^(?:net )?tax expenses?$/);
  // Without a printed total the parts are added. The checks then compare the sum with the profit.
  const parts = s.all('income', /^current (?:income )?tax\b|^deferred (?:income )?tax\b|^(?:short|excess|tax|adjustment|current).*(?:earlier|prior|previous) (?:years?|periods?)/, undefined, /comprehensive|reclassified/);
  // "Owners of the Company", "Equity holders of the parent" or the company's own name: the one that is not the minority.
  // Only the nearest heading counts: this split often stands below "Other comprehensive income".
  const sharedOut = (r: Found) => { const near = r.group.split(' > ').at(-1)!; return SHARED_OUT.test(near) && !/comprehensive|earnings|per share/.test(`${near} ${r.name}`); };
  const owners = s.all('income', /./).find((r) => sharedOut(r) && !MINORITY.test(r.name)) ?? s.one('income', /^(?:net )?profit.*attributable to (?:the )?(?:owners|equity ?holders|shareholders|equity shareholders|group)/, undefined, /comprehensive/);
  // With minority owners and no split, the only profit on the page is not the shareholders' own.
  const split = s.all('balance', MINORITY).length > 0 || s.all('income', MINORITY).length > 0;
  const profit = owners ?? (split ? undefined : s.one('income', PROFIT, undefined, NOT_PROFIT));
  return [['taxExpense', total ? plus(total) : parts.length > 1 ? plus(...parts) : []], ['netIncome', plus(profit)]];
}
function totalAssets(s: Statement): LineSource[] {
  const named = s.one('balance', /^total assets?$/);
  if (named) return plus(named);
  // Banks and some companies print only "Total" under each side.
  return plus(s.all('balance', /^(?:grand )?total(?: equity and liabilities| capital and liabilities| liabilities and equity)?$/).at(-1));
}

function bank(s: Statement): [LineItem, LineSource[]][] {
  const earned = s.one('income', /^interest (?:earned|income)$/), other = s.one('income', /^other income$/), paid = s.one('income', /^interest (?:expended|expense)$/);
  const deposits = s.one('balance', /^deposits$/), borrowings = s.one('balance', /^borrowings$/), rest = s.one('balance', /^other liabilities and provisions?$|^other liabilities$/);
  // The group accounts of a bank that owns an insurer also show what is owed to those who hold its policies.
  const insured = s.all('balance', /^(?:liabilities (?:to|towards|for) )?policy ?holders'?(?: funds?| liabilities)?$|^liabilities on (?:insurance )?policies in force$/);
  const OWN = /^(?:equity )?(?:share )?capital$|^reserves and surplus$|^employees?'? stock options?.*outstanding|^share (?:application money|warrants)/;
  const own = s.all('balance', OWN), known = new Set([deposits, borrowings, rest, ...insured]);
  // A row on this side that we do not know may be a debt or the owners' money, so the sum is not made.
  const unknown = s.all('balance', /./, /liabilities(?: >.*)?$/, /(?:^|> )assets/).filter((r) => !known.has(r) && !OWN.test(r.name) && !MINORITY.test(r.name) && !/^(?:grand )?total\b|^contingent|^bills for collection/.test(r.name));
  const cash = [s.one('balance', /^cash and balances with (?:the )?reserve bank/), s.one('balance', /^balances? with banks/)];
  const shares = s.all('income', /minority interest|non-? ?controlling interest/).length > 0;
  const group = s.one('income', /^(?:consolidated )?(?:net )?profit.*attributable to (?:the )?(?:group|shareholders|equity)|^consolidated (?:net )?profit for the year$/, undefined, /brought forward/);
  return [
    // Net of the interest it pays, as for every other bank we hold, so that a margin means the same.
    ['revenue', whole([earned, other, paid], [...plus(earned, other), ...minus(paid)])],
    ['interestIncome', plus(earned)], ['interestExpense', plus(paid)], ['netInterestIncome', whole([earned, paid], [...plus(earned), ...minus(paid)])],
    ['netIncome', plus(group ?? (shares ? undefined : s.one('income', /^(?:net )?profit(?: ?\/? ?\(loss\))? for the (?:year|period)$/, undefined, NOT_PROFIT)))], ['eps', basicEps(s)],
    ['deposits', plus(deposits)], ['borrowings', plus(borrowings)], ['totalDebt', plus(borrowings)], ['netAdvances', plus(s.one('balance', /^(?:loans and )?advances$/))], ['securities', plus(s.one('balance', /^investments$/))], ['ppeNet', plus(s.one('balance', /^fixed assets$|^property,? plant and equipment$/))],
    ['cashAndEquivalents', whole(cash, plus(...cash))], ['totalAssets', totalAssets(s)], ['totalLiabilities', unknown.length ? [] : whole([deposits, borrowings, rest], plus(deposits, borrowings, rest, ...insured))],
    ['shareholdersEquity', own.some((r) => /capital$/.test(r.name)) && own.some((r) => /^reserves/.test(r.name)) ? plus(...own) : []], ['minorityInterest', plus(s.one('balance', MINORITY))],
    ...cashItems(s, PROPERTY),
  ];
}

function nbfc(s: Statement): [LineItem, LineSource[]][] {
  const debt = [...s.all('balance', /^debt securities$/), ...s.all('balance', /^borrowings(?: ?\(?other than debt securities\)?)?$/), ...s.all('balance', /^subordinated liabilities$/)];
  const base = new Map(general(s));
  const take = (...items: LineItem[]) => items.map((i): [LineItem, LineSource[]] => [i, base.get(i) ?? []]);
  const operations = s.one('income', /^total revenue(?:s)? from operations$/) ?? s.one('income', /^revenues? from operations$/), paid = s.one('income', /^finance costs?$|^interest expenses?$/);
  return [
    // After the interest it pays, like the revenue of a bank.
    ['revenue', whole([operations, paid], [...plus(operations), ...minus(paid)])], ['interestIncome', plus(s.one('income', /^interest income$/))],
    ...take('interestExpense', 'depreciation', 'pretaxIncome', 'taxExpense', 'netIncome', 'eps', 'totalAssets', 'shareholdersEquity', 'minorityInterest', 'cashAndEquivalents', 'ppeNet'),
    ['provisions', plus(s.one('income', /^(?:net )?impairment (?:losses? )?on financial (?:instruments|assets)|^impairment of financial (?:instruments|assets)/))],
    ['netAdvances', plus(s.one('balance', /^loans(?: and advances)?$/))], ['securities', plus(s.one('balance', /^investments$/))], ['deposits', plus(s.one('balance', /^(?:public )?deposits$/, undefined, /assets/))],
    ['borrowings', plus(...debt)], ['totalDebt', plus(...debt)], ['totalLiabilities', plus(s.one('balance', /^total liabilities$/))],
    ...cashItems(s, PROPERTY),
  ];
}

const FORMATS: Record<Kind, (s: Statement) => [LineItem, LineSource[]][]> = { GENERAL: general, BANK: bank, NBFC: nbfc };
/** What we look for in each kind of accounts, so that a gap can be named. */
export const WANTED: Record<Kind, readonly LineItem[]> = {
  GENERAL: ['revenue', 'ebit', 'depreciation', 'interestExpense', 'pretaxIncome', 'taxExpense', 'netIncome', 'eps', 'receivables', 'inventory', 'currentAssets', 'ppeNet', 'cashAndEquivalents', 'totalAssets', 'currentLiabilities', 'longTermDebt', 'totalDebt', 'totalLiabilities', 'shareholdersEquity', 'operatingCashFlow', 'capex'],
  BANK: ['revenue', 'interestIncome', 'interestExpense', 'netInterestIncome', 'netIncome', 'eps', 'deposits', 'borrowings', 'netAdvances', 'securities', 'ppeNet', 'cashAndEquivalents', 'totalAssets', 'totalLiabilities', 'shareholdersEquity', 'operatingCashFlow', 'capex'],
  NBFC: ['revenue', 'interestIncome', 'interestExpense', 'provisions', 'depreciation', 'pretaxIncome', 'taxExpense', 'netIncome', 'eps', 'netAdvances', 'securities', 'borrowings', 'cashAndEquivalents', 'ppeNet', 'totalAssets', 'totalLiabilities', 'shareholdersEquity', 'operatingCashFlow', 'capex'],
};

/** Our lines and the printed rows each comes from, for one set of accounts. */
export function mapLines(tables: readonly ReadTable[], entityType: Kind): LineMapping[] {
  return FORMATS[entityType](new Statement(tables)).flatMap(([item, sources]) => (sources.length ? [{ item, sources, by: 'RULES' as const }] : []));
}

/** Banks, other lenders and companies print different forms. The words that only one of them uses decide. */
export function entityOf(tables: readonly ReadTable[]): EntityKind {
  const names = tables.flatMap((t) => t.rows.flatMap((r) => [plainLabel(r.label), ...r.under.map(plainLabel)]));
  const hits = (...words: RegExp[]) => words.filter((w) => names.some((n) => w.test(n))).length;
  if (hits(/^interest (?:earned|expended)$/, /^advances$/, /^provisions and contingencies$/, /balances with (?:the )?reserve bank/) >= 2) return 'BANK';
  if (hits(/policyholders/, /^premiums? earned/, /benefits paid/) >= 2) return 'INSURER';
  if (hits(/^debt securities$/, /^subordinated liabilities$/, /impairment on financial instruments/, /^borrowings \(?other than debt securities/, /^loans$/, /^non-? ?financial (?:assets|liabilities)$/) >= 3) return 'NBFC';
  return 'GENERAL';
}
