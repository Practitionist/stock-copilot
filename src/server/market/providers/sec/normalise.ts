import { z } from 'zod';
import type { LineItem, StatementItems } from '../../../../contracts/metrics.ts';
import { buildVersions, chooseDefinitions, differs, findCompatible, type Compatible, type Dated, type Definitions, type Resolved, type Values, type Version } from './definitions.ts';
import { IFRS_SPECS, INDIAN_BANK_SPECS, ITEM_SPECS, OPTIONAL_PARTS, OVERLAPPING, RULE_TAGS, ruleId, type ItemSpec, type TagRule } from './tags.ts';

/** Turns SEC "company facts" (every XBRL value a company ever reported) into versioned statements. Pure. */
const factSchema = z.object({ start: z.string().optional(), end: z.string(), val: z.number(), accn: z.string(), fy: z.number().nullish(), fp: z.string().nullish(), form: z.string(), filed: z.string() });
export const companyFactsSchema = z.object({
  cik: z.union([z.number(), z.string()]), entityName: z.string(),
  facts: z.record(z.string(), z.record(z.string(), z.object({ units: z.record(z.string(), z.array(factSchema)) }))),
});
export type CompanyFacts = z.infer<typeof companyFactsSchema>;
type Fact = z.infer<typeof factSchema>;

export interface SecStatement {
  periodType: 'ANNUAL' | 'QUARTER'; periodEnd: string; fiscalLabel: string; currency: string; items: StatementItems;
  accession: string; form: string; filedAt: string; derivation: string | null;
  /** Items reported under another definition in the earlier periods of this type, so they must not be compared with them. */
  definitionBreaks: LineItem[];
  /** Items whose value differs from the version before only because the definition changed, not because of a restatement. */
  redefined: LineItem[];
}

const ANNUAL_FORMS = /^(10-K|20-F|40-F)(\/A)?$/;
const FORMS = /^(10-K|10-Q|20-F|40-F|8-K)(\/A)?$/;
const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
/** Filers sometimes date a period's first day one day off. */
const sameStart = (a: string, b: string) => Math.abs(days(a, b)) <= 3;
const isQuarter = (n: number) => n >= 75 && n <= 125; // 12- to 17-week quarters exist
const isYear = (n: number) => n >= 350 && n <= 380; // 52- and 53-week years

interface Filing { accn: string; form: string; filed: string; fy: number | null; fp: string | null; docEnd: string; facts: Map<string, Fact[]>; coverShares: Fact | null; untracked: Set<string> }
interface Window { start: string; end: string }
type Report = Dated<Filing>;

export interface NormaliseOptions {
  lender: boolean; maxAnnual?: number; maxQuarters?: number;
  /** An Indian company's 20-F reports: yearly only, rupees before the dollar translation, and nothing per share. */
  indianFiler?: boolean;
}
type Taxonomy = 'us-gaap' | 'ifrs-full';

function specsFor(taxonomy: Taxonomy, { lender, indianFiler = false }: NormaliseOptions): ItemSpec[] {
  const usGaap = indianFiler ? [...INDIAN_BANK_SPECS, ...ITEM_SPECS.filter((s) => !INDIAN_BANK_SPECS.some((b) => b.item === s.item))] : ITEM_SPECS;
  return (taxonomy === 'ifrs-full' ? IFRS_SPECS : usGaap)
    .filter((s) => (s.lendersOnly ? lender : true) && (s.generalOnly ? !lender : true) && !(indianFiler && s.unit !== 'money'));
}

export function normaliseCompanyFacts(input: CompanyFacts, options: NormaliseOptions): SecStatement[] {
  // One rulebook and one currency for the whole company, so no series can mix them.
  const taxonomy: Taxonomy = options.indianFiler && input.facts['ifrs-full']?.Assets ? 'ifrs-full' : 'us-gaap';
  const gaap = input.facts[taxonomy];
  if (!gaap) return [];
  const currency = statementCurrency(gaap, options.indianFiler ? 'INR' : null);
  if (!currency) return [];
  const filings = groupByFiling(input, taxonomy, currency);
  const specs = specsFor(taxonomy, options);

  const annualReports = reportsByEnd(filings, specs, 'ANNUAL');
  const quarterReports = reportsByEnd(filings, specs, 'QUARTER');
  // Fourth quarters come from the annual filing. Other quarters also get the cash flow items 10-Qs give for the year to date.
  for (const end of annualReports.keys()) quarterReports.delete(end);
  for (const reports of quarterReports.values()) fillFromYearToDate(filings, specs, reports);
  const fourth = fourthQuarters(filings, specs, annualReports);
  for (const [end, reports] of fourth) quarterReports.set(end, reports);
  const compatible = findCompatible([...annualReports.values(), ...quarterReports.values()]);

  const annual = buildSeries(annualReports, specs, 'ANNUAL', currency, compatible);
  if (options.indianFiler) for (const list of annual.values()) for (const s of list) s.fiscalLabel = `FY${s.periodEnd.slice(0, 4)}`; // Indian years are named after the March they end in
  const quarters = buildSeries(quarterReports, specs, 'QUARTER', currency, compatible, new Set(fourth.keys()));

  const latest = (periods: Map<string, SecStatement[]>, max: number) => [...periods.keys()].sort().slice(-max).flatMap((k) => periods.get(k) ?? []);
  return [...latest(annual, options.maxAnnual ?? 12), ...latest(quarters, options.maxQuarters ?? 24)];
}

/** The currency of the newest balance sheet. Companies may report convenience translations beside it, so `preferred` wins when it covers that date. */
function statementCurrency(gaap: CompanyFacts['facts'][string], preferred: string | null): string | null {
  let best: { unit: string; end: string; count: number } | null = null;
  for (const [unit, facts] of Object.entries(gaap.Assets?.units ?? {})) {
    const end = facts.reduce((max, f) => (f.end > max ? f.end : max), '');
    if (/^[A-Z]{3}$/.test(unit) && (!best || end > best.end || (end === best.end && best.unit !== preferred && (unit === preferred || facts.length > best.count)))) best = { unit, end, count: facts.length };
  }
  return best?.unit ?? null;
}

function groupByFiling(input: CompanyFacts, taxonomy: Taxonomy, currency: string): Filing[] {
  const units: Record<ItemSpec['unit'], string> = { money: currency, perShare: `${currency}/shares`, shares: 'shares' };
  const wanted = new Set(Object.values(units));
  const byAccession = new Map<string, Filing>();
  const filingFor = (f: Fact): Filing => {
    let filing = byAccession.get(f.accn);
    if (!filing) byAccession.set(f.accn, (filing = { accn: f.accn, form: f.form, filed: f.filed, fy: f.fy ?? null, fp: f.fp ?? null, docEnd: '', facts: new Map(), coverShares: null, untracked: new Set() }));
    return filing;
  };
  for (const [tag, { units: byUnit }] of Object.entries(input.facts[taxonomy] ?? {})) {
    if (!RULE_TAGS.has(tag)) continue;
    for (const [unit, facts] of Object.entries(byUnit)) {
      if (!wanted.has(unit)) continue;
      for (const f of facts) {
        if (!FORMS.test(f.form)) continue;
        const filing = filingFor(f);
        const list = filing.facts.get(tag);
        if (list) list.push(f); else filing.facts.set(tag, [f]);
        if (f.start && f.end > filing.docEnd) filing.docEnd = f.end;
      }
    }
  }
  for (const f of input.facts.dei?.EntityCommonStockSharesOutstanding?.units.shares ?? []) {
    const filing = byAccession.get(f.accn);
    if (filing) filing.coverShares = f;
  }
  const filings = [...byAccession.values()].filter((f) => f.docEnd).sort((a, b) => a.filed.localeCompare(b.filed) || a.accn.localeCompare(b.accn));
  markUntracked(filings);
  return filings;
}

/**
 * A missing optional part (commercial paper, for example) normally means there was none. But when an earlier
 * filing gave an amount for a date and this one repeats the date without it, the company has moved it to a tag
 * we do not read. Totals that need it are then unknown for this filing, not smaller.
 */
function markUntracked(filings: Filing[]) {
  const known = new Map<string, Set<string>>();
  for (const filing of filings) {
    const dates = new Set((filing.facts.get('Assets') ?? []).map((f) => f.end));
    for (const tag of OPTIONAL_PARTS) {
      const here = new Map((filing.facts.get(tag) ?? []).filter((f) => f.start === undefined).map((f) => [f.end, f.val]));
      const parent = new Set((filing.facts.get(OVERLAPPING[tag] ?? '') ?? []).map((f) => f.end));
      const before = known.get(tag) ?? new Set<string>();
      if ([...dates].some((d) => before.has(d) && !here.has(d) && !parent.has(d))) filing.untracked.add(tag);
      for (const [end, val] of here) if (val !== 0) before.add(end);
      known.set(tag, before);
    }
  }
}

function valueOf(filing: Filing, tag: string, window: Window, kind: ItemSpec['kind']): number | null {
  const fact = filing.facts.get(tag)?.find((f) => f.end === window.end && (kind === 'flow' ? f.start === window.start : f.start === undefined));
  return fact ? fact.val : null;
}

function applyRule(filing: Filing, rule: TagRule, window: Window, kind: ItemSpec['kind']): Resolved | null {
  if (typeof rule === 'string') {
    const value = valueOf(filing, rule, window, kind);
    return value === null ? null : { value, rule };
  }
  if ('tag' in rule) {
    // Not given for this date but given for another: a later report's opening balance, which then includes what `unless` stands for.
    const other = (tag: string) => { const v = valueOf(filing, tag, window, kind); return v === null ? (filing.facts.get(tag) ?? []).some((f) => f.val !== 0) : v !== 0; };
    const value = rule.unless.some(other) ? null : valueOf(filing, rule.tag, window, kind);
    return value === null ? null : { value, rule: rule.as };
  }
  let total = 0;
  for (const tag of rule.all) {
    const value = valueOf(filing, tag, window, kind);
    if (value === null) return null;
    total += value;
  }
  for (const tag of rule.plus ?? []) {
    if (filing.untracked.has(tag)) return null;
    const parent = OVERLAPPING[tag];
    if (parent && valueOf(filing, parent, window, kind) !== null) continue;
    total += valueOf(filing, tag, window, kind) ?? 0;
  }
  return { value: total, rule: ruleId(rule) };
}

function resolveItems(filing: Filing, specs: readonly ItemSpec[], window: Window): Values {
  const out: Values = new Map();
  for (const spec of specs) {
    const all = spec.rules.flatMap((rule) => applyRule(filing, rule, window, spec.kind) ?? []);
    const found = all.filter((v, i) => all.findIndex((x) => x.rule === v.rule) === i);
    if (found.length > 0) out.set(spec.item, [...(out.get(spec.item) ?? []), ...found]);
  }
  // Cover-page share count, dated a few weeks after the period, only for the filing's own period.
  const cover = filing.coverShares;
  if (!out.has('sharesOutstanding') && specs.some((s) => s.unit === 'shares') && cover && window.end === filing.docEnd && days(window.end, cover.end) >= 0 && days(window.end, cover.end) <= 120)
    out.set('sharesOutstanding', [{ value: cover.val, rule: 'dei:EntityCommonStockSharesOutstanding' }]);
  return out;
}

/** Every distinct income-statement window in a filing. */
function windowsIn(filing: Filing, accept: (length: number) => boolean): Window[] {
  const seen = new Map<string, Window>();
  for (const tag of ['NetIncomeLoss', 'ProfitLoss', 'Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet', 'Revenue'])
    for (const f of filing.facts.get(tag) ?? []) if (f.start && accept(days(f.start, f.end))) seen.set(`${f.start}|${f.end}`, { start: f.start, end: f.end });
  return [...seen.values()];
}

function reportsByEnd(filings: Filing[], specs: readonly ItemSpec[], periodType: 'ANNUAL' | 'QUARTER'): Map<string, Report[]> {
  const byEnd = new Map<string, Report[]>();
  // Some 10-Qs (Amazon's) add the last twelve months. That is a fiscal year only when an annual report ends on the same day.
  const yearEnds = new Set(filings.filter((f) => ANNUAL_FORMS.test(f.form)).flatMap((f) => windowsIn(f, isYear).map((w) => w.end)));
  for (const filing of filings) {
    for (const window of windowsIn(filing, periodType === 'ANNUAL' ? isYear : isQuarter)) {
      if (periodType === 'ANNUAL' && filing.form.startsWith('10-Q') && !yearEnds.has(window.end)) continue;
      const list = byEnd.get(window.end) ?? [];
      if (!byEnd.has(window.end)) byEnd.set(window.end, list);
      if (!list.some((r) => r.filing.accn === filing.accn)) list.push({ filing, window, values: resolveItems(filing, specs, window) });
    }
  }
  return byEnd;
}

function buildSeries(periods: Map<string, Report[]>, specs: readonly ItemSpec[], periodType: 'ANNUAL' | 'QUARTER', currency: string, compatible: Compatible, fourth: ReadonlySet<string> = new Set()): Map<string, SecStatement[]> {
  const definitions = chooseDefinitions(periods, specs.map((s) => s.item), compatible);
  return new Map([...periods].map(([end, reports]) => {
    const versions = buildVersions(reports, definitions.chosen.get(end)!, compatible);
    const derivation = (v: Version<Filing>) => (fourth.has(end) ? 'fourth quarter: full year minus nine months' : [...v.items.values()].some((i) => i.derived) ? 'cash flow items: year to date minus the earlier year to date' : null);
    return [end, versions.map((v) => toStatement(v, versions[0].report, definitions, periodType, currency, derivation(v)))];
  }));
}

/**
 * 10-Qs report cash flow for the year to date only. Q2 = 6M minus 3M, Q3 = 9M minus 6M, same tag both times.
 * Only the period's own filing is used: a later filing's columns may mix restated and original amounts.
 */
function fillFromYearToDate(filings: Filing[], specs: readonly ItemSpec[], reports: Report[]) {
  const own = reports.find((r) => r.filing.docEnd === r.window.end);
  if (!own) return;
  const ytd = windowsIn(own.filing, (n) => n > 125 && n < 350).find((w) => w.end === own.window.end);
  const earlier = ytd && originalYearToDate(filings, ytd.start, own.window.start);
  if (!earlier) return;
  for (const [item, list] of subtract(specs, { filing: own.filing, window: ytd }, earlier)) {
    const direct = own.values.get(item) ?? [];
    // Kept beside a directly reported figure too: that one may carry a tag the company uses nowhere else.
    own.values.set(item, [...direct, ...list.filter((v) => !direct.some((d) => d.rule === v.rule)).map((v) => ({ ...v, derived: true }))]);
  }
}

/** The filing that first reported the window starting at `start` and ending the day before `nextStart`. */
function originalYearToDate(filings: Filing[], start: string, nextStart: string): { filing: Filing; window: Window } | null {
  for (const filing of filings) {
    if (Math.abs(days(filing.docEnd, nextStart) - 1) > 1) continue;
    const window = windowsIn(filing, (n) => n >= 75 && n < 350).find((w) => sameStart(w.start, start) && w.end === filing.docEnd);
    if (window) return { filing, window };
  }
  return null;
}

interface Source { filing: Filing; window: Window }
/** Long minus short for every flow item, under each tag both filings report. Per-share figures do not subtract. */
function subtract(specs: readonly ItemSpec[], long: Source, short: Source): Values {
  const out: Values = new Map();
  for (const spec of specs) {
    if (spec.kind !== 'flow' || spec.unit !== 'money') continue;
    const list = spec.rules.flatMap((rule): Resolved[] => {
      const a = applyRule(long.filing, rule, long.window, 'flow'), b = applyRule(short.filing, rule, short.window, 'flow');
      return a && b ? [{ value: a.value - b.value, rule: a.rule }] : [];
    });
    if (list.length > 0) out.set(spec.item, [...(out.get(spec.item) ?? []), ...list]);
  }
  return out;
}

/**
 * No filing covers the fourth quarter alone, so it is the full year minus the first nine months, both from the
 * filings of the same year. The next year's filings show both again: they count only for a tag the first ones did
 * not have, or when the year AND the nine months were both restated. Mixing a restated year with an original
 * nine months would invent a quarter.
 */
function fourthQuarters(filings: Filing[], specs: readonly ItemSpec[], annual: Map<string, Report[]>): Map<string, Report[]> {
  const out = new Map<string, Report[]>();
  const stocks = new Set(specs.filter((s) => s.kind === 'stock').map((s) => s.item));
  for (const [end, reports] of annual) {
    const first = reports.find((r) => r.filing.docEnd === end && ANNUAL_FORMS.test(r.filing.form));
    if (!first) continue;
    const nineMonths = filings.flatMap((filing): Report[] => {
      const window = windowsIn(filing, (n) => n > 220 && n < 310).find((w) => sameStart(w.start, first.window.start) && isQuarter(days(w.end, end)));
      return window ? [{ filing, window, values: resolveItems(filing, specs, window) }] : [];
    });
    const own = nineMonths.find((r) => r.filing.docEnd === r.window.end);
    if (!own) continue;
    const window = { start: addDay(own.window.end), end };
    const balances = (r: Report) => [...r.values].filter(([item]) => stocks.has(item));
    const list: Report[] = [{ filing: first.filing, window, values: new Map([...balances(first), ...subtract(specs, first, own)]) }];

    for (const later of reports.slice(reports.indexOf(first) + 1)) {
      const matching = nineMonths.filter((r) => r.filing.docEnd > end && r.filing.filed <= later.filing.filed).at(-1);
      const values: Values = new Map(balances(later));
      if (matching) for (const [item, found] of subtract(specs, later, matching)) {
        const changed = (now: Report, then: Report, rule: string) => { const a = now.values.get(item)?.find((v) => v.rule === rule), b = then.values.get(item)?.find((v) => v.rule === rule); return !a || !b || differs(a.value, b.value); };
        const kept = found.filter(({ rule }) => changed(later, first, rule) && changed(matching, own, rule));
        if (kept.length > 0) values.set(item, kept);
      }
      list.push({ filing: later.filing, window, values });
    }
    out.set(end, list);
  }
  return out;
}
const addDay = (date: string) => new Date(Date.parse(date) + DAY).toISOString().slice(0, 10);

function toStatement({ report, items: resolved, redefined }: Version<Filing>, labelFrom: Report, definitions: Definitions, periodType: 'ANNUAL' | 'QUARTER', currency: string, derivation: string | null): SecStatement {
  const items: StatementItems = {};
  for (const [item, { value }] of resolved) items[item] = value;
  // Banks may tag these two for different loan populations. Net cannot exceed gross, so drop gross.
  if (typeof items.grossAdvances === 'number' && typeof items.netAdvances === 'number' && items.netAdvances > items.grossAdvances) delete items.grossAdvances;
  return {
    periodType, periodEnd: report.window.end, fiscalLabel: fiscalLabel(labelFrom, report, periodType), currency, items,
    accession: report.filing.accn, form: report.filing.form, filedAt: report.filing.filed, derivation, definitionBreaks: definitions.breaks.get(report.window.end) ?? [], redefined,
  };
}

/** `fy`/`fp` describe the filing, not the fact, so a prior-year comparative is shifted back by whole years. */
function fiscalLabel(from: Report, report: Report, periodType: 'ANNUAL' | 'QUARTER'): string {
  const { filing } = from;
  const back = Math.round(days(report.window.end, filing.docEnd) / 365.25);
  const year = filing.fy === null ? `(ended ${report.window.end})` : String(filing.fy - back);
  if (periodType === 'ANNUAL') return `FY${year}`;
  if (filing.fp === 'FY') return `${report.window.end === filing.docEnd ? 'Q4 ' : `Quarter to ${report.window.end}, `}FY${year}`;
  return `${/^Q[1-3]$/.test(filing.fp ?? '') ? filing.fp : 'Quarter'} FY${year}`;
}
