import { METRICS } from '../contracts/metrics.ts';

/** Terms from accounts and filings with what they mean, for people who asked for plain words. Longer names first. */
const TERMS: [RegExp, string][] = [
  [/\bEBITDA\b/, 'profit before interest, tax and depreciation'], [/\bEBIT\b/, 'profit before interest and tax'], [/\bROCE\b/, 'yearly return on the money used in the business'], [/\bROIC\b/, 'after-tax return on invested money'],
  [/\bROE\b/, 'yearly return on shareholders’ money'], [/\bROA\b/, 'yearly return on everything the company owns'], [/\b10-K\b/, 'the yearly report US companies file'], [/\b10-Q\b/, 'the quarterly report US companies file'], [/\b8-K\b/, 'a notice US companies file when something important happens'],
  [/\bCAGR\b/, 'average growth a year'], [/\bYoY\b/, 'compared with a year earlier'], [/\b(?:gross |net )?NPAs?\b/i, 'loans that have stopped being repaid'], [/\bcredit cost\b/i, 'what a lender set aside for bad loans in the year, compared with all its loans'], [/\bprovision coverage\b/i, 'the share of bad loans already set aside for'], [/\btheses\b|\bthesis\b/i, 'your written reason for owning a company'], [/\bNIM\b/, 'what a lender earns on loans after paying for its money'], [/\bCASA(?: ratio)?\b/, 'low-cost current and savings deposits'],
  [/\bP\/E\b/, 'price paid for each unit of yearly profit'], [/\bP\/B\b/, 'price compared with book value'], [/\bEPS\b/, 'profit for each share'], [/\bbasis points\b|\bbps\b/i, 'hundredths of a percentage point'], [/\bfree cash flow\b/i, 'cash left after investing in the business'],
  [/\bdebt to equity\b/i, 'borrowing compared with shareholders’ money'], [/\breceivables\b/i, 'money customers still owe'], [/\bcapex\b|\bcapital expenditure\b/i, 'money spent on plants and equipment'], [/\boperating margin\b/i, 'what is left from each sale after running costs'],
  [/\bgross margin\b/i, 'what is left from each sale after direct costs'], [/\bcommercial paper\b/i, 'short-term borrowing from investors'], [/\bcapital adequacy\b/i, 'a bank’s safety cushion compared with its risky assets'], [/\bpromoters?\b/i, 'the founders or controlling group'], [/\bpledged?\b/i, 'used as security for a loan'],
];
export interface ExplainedPart { text: string; /** What the term at the end of `text` means. Set only where the term first appears. */ meaning?: string }

/** Splits texts so that each term can be explained once, where it first appears. The words themselves never change. */
export function explainFirst(texts: readonly string[]): ExplainedPart[][] {
  const seen = new Set<number>();
  return texts.map((text) => {
    const cuts = TERMS.flatMap(([pattern, meaning], i) => {
      const m = seen.has(i) ? null : pattern.exec(text);
      if (!m) return [];
      seen.add(i);
      // "ROCE (yearly return...)" already carries its own explanation.
      return /^\s*\(/.test(text.slice(m.index + m[0].length)) ? [] : [{ from: m.index, end: m.index + m[0].length, meaning }];
    }).sort((a, b) => a.end - b.end);
    const out: ExplainedPart[] = [];
    let at = 0;
    for (const c of cuts) { if (c.from < at) continue; out.push({ text: text.slice(at, c.end), meaning: c.meaning }); at = c.end; }
    if (at < text.length || !out.length) out.push({ text: text.slice(at) });
    return out;
  });
}

const BY_LABEL = new Map<string, (typeof METRICS)[number]>(METRICS.map((m) => [m.label, m]));
/** The measure in a source label such as "Apple Inc.: ROCE, year to 26 September 2026". */
export const metricInLabel = (label: string) => BY_LABEL.get(/^(?:.*?: )?(.+?)(?:, (?:year|quarter) to .+)?$/.exec(label)?.[1] ?? '') ?? null;

/** How each measure is worked out, in words. Null means the company reports the figure itself. Mirrors the finance engine's README. */
export const FORMULA_WORDS: Record<string, string | null> = {
  revenue: null, net_income: null, ocf: null, promoter_holding: null, promoter_pledge: null,
  revenue_growth_yoy: 'the change in revenue from the same period a year earlier, as a share of the earlier figure', profit_growth_yoy: 'the change in net profit from the same period a year earlier, as a share of the earlier figure',
  revenue_cagr_3y: 'the steady yearly growth that takes revenue from three years ago to now', revenue_cagr_5y: 'the steady yearly growth that takes revenue from five years ago to now', profit_cagr_3y: 'the steady yearly growth that takes net profit from three years ago to now',
  gross_margin: 'gross profit divided by revenue', operating_margin: 'profit before interest and tax, divided by revenue', net_margin: 'net profit divided by revenue',
  roce: 'profit before interest and tax, divided by the average of total assets minus bills due within a year', roe: 'net profit divided by average shareholders’ equity', roic: 'profit before interest, after tax, divided by average debt plus equity minus cash', roa: 'net profit divided by average total assets',
  fcf: 'cash from operations minus what was spent on plants and equipment', ocf_to_ebitda: 'cash from operations divided by profit before interest, tax and depreciation', ocf_to_net_income: 'cash from operations divided by net profit',
  receivable_days: 'average money owed by customers divided by revenue, times 365', inventory_days: 'average stock divided by the cost of goods sold, times 365', debt_to_equity: 'total debt divided by shareholders’ equity', interest_cover: 'profit before interest and tax, divided by interest paid', current_ratio: 'assets that turn to cash within a year, divided by bills due within a year',
  market_cap: 'the latest closing price times the number of shares', pe: 'market value divided by twelve months of net profit', pb: 'market value divided by shareholders’ equity', fcf_yield: 'twelve months of free cash flow divided by market value', implied_fcf_growth: 'the yearly growth in free cash flow over ten years that would add up to today’s market value',
  beneish_m: 'eight ratios from two years of accounts, combined with the published Beneish weights', piotroski_f: 'one point for each of nine yes or no checks on the accounts', altman_z: 'four balance sheet ratios, combined with the published Altman weights', accruals_ratio: 'net profit minus cash from operations, divided by average total assets',
  nim: 'twelve months of net interest income divided by average earning assets', gross_npa: 'gross bad loans divided by gross loans', net_npa: 'net bad loans divided by net loans', provision_coverage: 'the part of gross bad loans already set aside for, divided by gross bad loans', capital_adequacy: 'total regulatory capital divided by risk-weighted assets', casa: 'current and savings deposits divided by total deposits',
  cost_of_funds: 'twelve months of interest paid divided by average deposits and borrowings', credit_cost: 'twelve months of loan provisions divided by average loans',
};

/** One line under a figure in the source sheet: reported by the company, or worked out by us and how. */
export function howWorkedOut(fact: { label: string; formulaVersion: string | null; provenance: { source: string } }): string {
  // The version of a figure that was copied and not worked out.
  if (fact.formulaVersion === 'stated@1') return 'As printed by the bank';
  const metric = metricInLabel(fact.label);
  const words = metric ? FORMULA_WORDS[metric.key] : undefined;
  if (words) return `Calculated by us from the filing: ${words}.`;
  // A quarter the company never published on its own is the year minus the other quarters.
  if (words === null && /\(derived/.test(fact.provenance.source)) return 'Calculated by us from reported figures. How is shown below.';
  if (words === null || !fact.formulaVersion) return 'Reported';
  return 'Calculated by us from the figures named above.';
}
