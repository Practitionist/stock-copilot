import { METRICS } from '../../../contracts/metrics.ts';

/**
 * Words that name a measure, and which metric keys they may stand for. Used to check that a number
 * is attached to the right measure. Keys that start with "x:" are measures we do not compute, such as
 * capex: naming one next to a figure for something else is just as wrong.
 */
export interface Term { text: string; start: number; end: number; keys: ReadonlySet<string> }

const YOY = ['revenue_growth_yoy', 'profit_growth_yoy'];
const CAGR = ['revenue_cagr_3y', 'revenue_cagr_5y', 'profit_cagr_3y'];
export const GROWTH_KEYS: ReadonlySet<string> = new Set([...YOY, ...CAGR]);
const REVENUE_GROWTH = ['revenue_growth_yoy', 'revenue_cagr_3y', 'revenue_cagr_5y'];
const PROFIT_GROWTH = ['profit_growth_yoy', 'profit_cagr_3y'];
const CASH_RATIOS = ['ocf_to_ebitda', 'ocf_to_net_income'];
const THREE = '(?:3|three)[- ]?(?:yr|year)s?';
const FIVE = '(?:5|five)[- ]?(?:yr|year)s?';
const SALES = '(?:revenues?|sales|turnover|top[- ]?line|total\\s+income)';
const PROFIT = '(?:net\\s+(?:profits?|income|earnings)|profits?(?:\\s+after\\s+tax)?|pat|earnings|bottom[- ]?line|munafa)';
const GROWTH = '(?:growth(?:\\s+rate)?|cagr)';

const TERMS: [string, string[]][] = [
  // Growth
  [`${THREE}\\s+${SALES}\\s+${GROWTH}|${SALES}\\s+${GROWTH}\\s*(?:\\(|over|in|for)?\\s*(?:the\\s+(?:last|past)\\s+)?${THREE}`, ['revenue_cagr_3y']],
  [`${FIVE}\\s+${SALES}\\s+${GROWTH}|${SALES}\\s+${GROWTH}\\s*(?:\\(|over|in|for)?\\s*(?:the\\s+(?:last|past)\\s+)?${FIVE}`, ['revenue_cagr_5y']],
  [`${THREE}\\s+${PROFIT}\\s+${GROWTH}|${PROFIT}\\s+${GROWTH}\\s*(?:\\(|over|in|for)?\\s*(?:the\\s+(?:last|past)\\s+)?${THREE}`, ['profit_cagr_3y']],
  [`${SALES}\\s+${GROWTH}|growth\\s+in\\s+(?:its\\s+|the\\s+)?${SALES}`, REVENUE_GROWTH], [`${PROFIT}\\s+${GROWTH}|growth\\s+in\\s+(?:its\\s+|the\\s+)?${PROFIT}`, PROFIT_GROWTH],
  [GROWTH, [...REVENUE_GROWTH, ...PROFIT_GROWTH, 'implied_fcf_growth', 'x:growth']],
  // Margins
  ['gross\\s+(?:profit\\s+)?margins?', ['gross_margin']], ['operating\\s+(?:profit\\s+)?margins?|opm|ebit\\s+margins?', ['operating_margin']],
  ['net\\s+(?:profit\\s+)?margins?|npm|pat\\s+margins?|profit\\s+margins?', ['net_margin']], ['ebitda\\s+margins?', ['x:ebitda_margin']], ['net\\s+interest\\s+margins?|nims?', ['nim']],
  ['margins?', ['gross_margin', 'operating_margin', 'net_margin', 'nim', 'x:ebitda_margin']],
  // Amounts. "Profit was 9.8% of revenue" is the net margin, so the ratio keys are allowed too.
  [SALES, ['revenue', ...REVENUE_GROWTH]], [`${PROFIT}|earned|bottom\\s+line`, ['net_income', ...PROFIT_GROWTH, 'net_margin', 'ocf_to_net_income']],
  ['operating\\s+profits?|ebit', ['x:ebit', 'operating_margin']], ['ebitda', ['x:ebitda', 'ocf_to_ebitda']], ['gross\\s+profits?', ['x:gross_profit', 'gross_margin']], ['net\\s+interest\\s+income|nii', ['x:nii']],
  ['earnings\\s+per\\s+share|eps', ['x:eps']], ['profits?\\s+before\\s+tax|pbt', ['x:pbt']], ['other\\s+income', ['x:other_income']],
  // Returns
  ['roce|returns?\\s+on\\s+capital(?:\\s+employed)?', ['roce']], ['roe|returns?\\s+on\\s+(?:shareholders[’\']?\\s+)?equity', ['roe']], ['roic|returns?\\s+on\\s+invested\\s+(?:capital|money)', ['roic']], ['roa|returns?\\s+on\\s+(?:total\\s+)?assets', ['roa']],
  ['returns?(?!\\s+to\\b)', ['roce', 'roe', 'roic', 'roa', 'x:returns']],
  // Cash
  ['free\\s+cash\\s*flows?\\s+yield|fcf\\s+yield', ['fcf_yield']], ['free\\s+cash(?:\\s*flows?)?|fcf', ['fcf', 'fcf_yield']], ['operating\\s+cash(?:\\s*flows?)?|cash\\s*flows?\\s+from\\s+operati(?:ons|ng(?:\\s+activities)?)|cash\\s+from\\s+operations|ocf|cfo', ['ocf', ...CASH_RATIOS]],
  ['cash\\s+conversion', CASH_RATIOS], ['cash\\s+(?:balance|and\\s+(?:cash\\s+)?equivalents|in\\s+hand|on\\s+hand|pile|reserves?)|cash\\s+and\\s+bank\\s+balances?', ['x:cash_balance']], ['cash(?:\\s*flows?)?', ['ocf', 'fcf', ...CASH_RATIOS, 'x:cash_balance']],
  ['(?:trade\\s+)?receivables?(?:\\s+days)?|debtors?(?:\\s+days)?|collection\\s+period', ['receivable_days', 'x:receivables']], ['inventor(?:y|ies)(?:\\s+days)?|stock\\s+days', ['inventory_days', 'x:inventory']], ['payables?(?:\\s+days)?|creditors?', ['x:payables']],
  // Balance sheet
  ['debt[- ]?(?:to|\\/)[- ]?equity(?:\\s+ratio)?|d\\s?\\/\\s?e(?:\\s+ratio)?|gearing|leverage', ['debt_to_equity']], ['(?:net\\s+)?debts?|borrowings?', ['debt_to_equity', 'x:debt']], ['interest\\s+cover(?:age)?(?:\\s+ratio)?', ['interest_cover']], ['current\\s+ratio', ['current_ratio']], ['equity\\s+to\\s+assets|equity[- ]to[- ]assets\\s+ratio', ['x:equity_to_assets']],
  // Valuation
  ['market\\s?cap(?:itali[sz]ation)?|market\\s+value|m-?cap', ['market_cap']], ['p\\s?\\/\\s?e(?:\\s+(?:ratio|multiple))?|price[- ]to[- ]earnings|pe\\s+(?:ratio|multiple)|times\\s+(?:trailing\\s+)?earnings', ['pe']], ['p\\s?\\/\\s?b(?:\\s+(?:ratio|multiple))?|price[- ]to[- ]book|times\\s+book', ['pb']],
  ['implied\\s+growth|growth\\s+already\\s+in\\s+the\\s+price', ['implied_fcf_growth']], ['share\\s+price|stock\\s+price', ['x:price']],
  // Forensic
  ['beneish(?:\\s+m[- ]?score)?|m[- ]score', ['beneish_m']], ['piotroski(?:\\s+f[- ]?score)?|f[- ]score', ['piotroski_f']], ['altman(?:\\s+z\\S?(?:[- ]?score)?)?|z[- ]score', ['altman_z']], ['accruals?(?:\\s+ratio)?', ['accruals_ratio']],
  // Lenders
  ['gross\\s+(?:npas?|bad\\s+loans?|non[- ]?performing\\s+(?:assets?|loans?|advances?))(?:\\s+ratio)?|gnpas?', ['gross_npa']], ['net\\s+(?:npas?|bad\\s+loans?|non[- ]?performing\\s+(?:assets?|loans?|advances?))(?:\\s+ratio)?|nnpas?', ['net_npa']], ['npas?|bad\\s+loans?|non[- ]?performing\\s+(?:assets?|loans?|advances?)', ['gross_npa', 'net_npa', 'provision_coverage']],
  ['provision\\s+cover(?:age)?(?:\\s+ratio)?|pcr', ['provision_coverage']], ['capital\\s+adequacy(?:\\s+ratio)?|crar', ['capital_adequacy']], ['casa(?:\\s+ratio)?|low[- ]cost\\s+(?:deposits?|accounts?)', ['casa']], ['cost\\s+of\\s+(?:funds?|deposits)', ['cost_of_funds']], ['credit\\s+costs?', ['credit_cost']],
  // Ownership
  ['promoters?[’\']?s?\\s+(?:holdings?|stakes?|ownership|shareholding)|promoters?\\s+(?:hold|own|held|owned)', ['promoter_holding']], ['(?:promoters?[’\']?s?\\s+)?(?:share\\s+)?pledg(?:e[ds]?|ing)', ['promoter_pledge']],
  // Things filings give figures for that we do not compute
  ['capex|capital\\s+(?:expenditure|spending)', ['x:capex']], ['order\\s+(?:book|backlog|inflows?)|orders', ['x:orders']], ['attrition', ['x:attrition']], ['dividends?', ['x:dividend']], ['total\\s+loans|loans\\s+given|loan\\s+book|money\\s+(?:it\\s+has\\s+)?lent(?:\\s+out)?', ['x:loans']], ['deposits?', ['x:deposits', 'casa']], ['advances|loan\\s+book|loan\\s+growth', ['x:advances']],
  ['tax\\s+rate', ['x:tax']], ['market\\s+share', ['x:market_share']], ['headcount|employees', ['x:headcount']], ['volumes?', ['x:volume']], ['capacity(?:\\s+utili[sz]ation)?|utili[sz]ation', ['x:capacity']], ['exports?', ['x:exports']], ['other\\s+expenses|employee\\s+costs?|raw\\s+material\\s+costs?', ['x:costs']],
];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Each metric's own label always counts, so a label we display can never fail its own check. */
const LABELS: [string, string[]][] = METRICS.map((m) => [escapeRe(m.label.normalize('NFKC')).replace(/\s+/g, '\\s+'), [m.key]]);
const COMPILED = [...LABELS, ...TERMS].map(([source, keys]) => ({ pattern: new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, 'giu'), keys: new Set(keys) }));

/** Longest match first, no overlaps, in reading order. */
export function findTerms(text: string): Term[] {
  const all = COMPILED.flatMap(({ pattern, keys }) => [...text.matchAll(pattern)].map((m): Term => ({ text: m[0], start: m.index, end: m.index + m[0].length, keys })));
  const taken: Term[] = [];
  for (const t of all.sort((a, b) => b.end - b.start - (a.end - a.start))) {
    const clash = taken.findIndex((o) => t.start < o.end && o.start < t.end);
    if (clash === -1) taken.push(t);
    // The same words listed twice ("Revenue" is a label and a synonym): both meanings count.
    else if (taken[clash].start === t.start && taken[clash].end === t.end) taken[clash] = { ...t, keys: new Set([...taken[clash].keys, ...t.keys]) };
  }
  return taken.sort((a, b) => a.start - b.start);
}
export const shareKey = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].some((k) => b.has(k));
/** The measure a growth rate is about. */
export const baseKey = (key: string) => (/^revenue_/.test(key) ? 'revenue' : /^profit_/.test(key) ? 'net_income' : key);
