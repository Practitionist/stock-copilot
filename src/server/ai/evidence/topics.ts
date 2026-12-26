import type { InstrumentRef } from '../../../contracts/index.ts';
import { METRIC_BY_KEY, METRICS } from '../../../contracts/metrics.ts';

/** Loans that are not being paid back, in full. "Gross" and "net" before it make it one measure or the other. */
export const NOT_PAID = '(?:npas?|(?:bad|kharab|doob(?:t[aei]|e|a)(?:\\s+hu[aei])?|phans[ei](?:\\s+hu[aei])?)\\s+(?:loans?|debts?|karz[ae]?)|stressed\\s+(?:assets?|loans?|advances?)|non[\\s-]*performing\\s+(?:assets?|loans?|advances?|exposures?))';
/** "Net and gross NPAs" names both. */
const NET = 'net(?:\\s*(?:,|/|&|and|aur|or|vs\\.?)\\s*(?:the\\s+)?gross)?\\s+';

/** Words people use for each metric. Shared with the screener parser. */
export const METRIC_WORDS: Record<string, RegExp> = {
  revenue: /\b(?:revenue|sales|turnover|top\s?line)\b/i, net_income: /\b(?:net\s+(?:profit|income)|profits?|earnings|bottom\s?line|pat|munafa)\b/i,
  revenue_growth_yoy: /\b(?:revenue|sales)\s+growth\b/i, profit_growth_yoy: /\b(?:profit|earnings)\s+growth\b/i,
  gross_margin: /\bgross\s+margins?\b/i, operating_margin: /\b(?:operating|ebit)\s+margins?\b/i, net_margin: /\bnet\s+(?:profit\s+)?margins?\b|\bmargins?\b/i,
  roce: /\broce\b|\breturn\s+on\s+capital\b/i, roe: /\broe\b|\breturn\s+on\s+equity\b/i, roic: /\broic\b/i, roa: /\broa\b|\breturn\s+on\s+assets\b/i,
  ocf: /\b(?:cash\s+from\s+operations|operating\s+cash|cash\s?flows?|ocf)\b/i, fcf: /\b(?:free\s+cash|fcf)\b/i, ocf_to_net_income: /\b(?:cash\s+(?:vs|versus|conversion|with\s+profits?|against\s+profits?)|arriv\w+\s+as\s+cash|profits?\s+(?:real|into\s+cash|as\s+cash))\b/i,
  receivable_days: /\breceivables?\b|\bdebtors?\b/i, inventory_days: /\binventor(?:y|ies)\b|\bstock\s+days\b/i,
  debt_to_equity: /\bdebts?\b|\bborrow\w*\b|\bleverage\b|\bkarz[ae]?\b/i, interest_cover: /\binterest\s+cover\w*\b/i, current_ratio: /\bcurrent\s+ratio\b|\bliquidity\b/i,
  market_cap: /\bmarket\s?(?:cap\w*|value)\b/i, pe: /\bp\s?\/?\s?e\b|\bvaluation\b|\bexpensive\b|\bvalued\b/i, pb: /\bp\s?\/?\s?b\b|\bprice\s+to\s+book\b/i, implied_fcf_growth: /\b(?:priced\s+in|in\s+the\s+price|reverse\s+dcf)\b/i,
  beneish_m: /\bbeneish\b|\bmanipulat\w*\b|\baccounting\b|\bfraud\b|\bforensic\b/i, piotroski_f: /\bpiotroski\b|\bf-?score\b/i, altman_z: /\baltman\b|\bbankrupt\w*\b|\bdistress\b/i,
  nim: /\bnims?\b|\b(?:interest|byaa?j)\s+margins?\b/i, gross_npa: new RegExp(`\\bgnpas?\\b|(?<!\\bnet\\s+)\\b${NOT_PAID}\\b|\\basset\\s+quality\\b|\\bgross\\s*(?:,|/|&|and|aur|or|vs\\.?)\\s*(?:the\\s+)?net\\s+${NOT_PAID}\\b`, 'i'), net_npa: new RegExp(`\\bnnpas?\\b|\\b${NET}${NOT_PAID}\\b`, 'i'), provision_coverage: /\bprovision\w*\b|\bpcr\b/i,
  capital_adequacy: /\bcapital\s+adequacy\b|\bcar\b|\bcrar\b/i, casa: /\bcasa\b/i, cost_of_funds: /\bcost\s+of\s+funds\b/i, credit_cost: /\bcredit\s+costs?\b/i,
  promoter_holding: /\bpromoters?\b/i, promoter_pledge: /\bpledg\w*\b/i,
};

/** Figures that help to read the one that was asked about. */
const RELATED: Record<string, string[]> = {
  revenue: ['revenue_growth_yoy', 'revenue_cagr_3y'], net_income: ['profit_growth_yoy', 'net_margin'], revenue_growth_yoy: ['revenue', 'revenue_cagr_3y'], profit_growth_yoy: ['net_income', 'profit_cagr_3y'],
  gross_margin: ['operating_margin', 'net_margin'], operating_margin: ['gross_margin', 'net_margin'], net_margin: ['gross_margin', 'operating_margin'],
  roce: ['operating_margin', 'roe'], roe: ['net_margin', 'debt_to_equity', 'roa'], roic: ['roce', 'operating_margin'], roa: ['roe', 'net_margin'],
  ocf: ['fcf', 'ocf_to_net_income'], fcf: ['ocf', 'net_income'], ocf_to_net_income: ['ocf', 'net_income', 'ocf_to_ebitda'],
  receivable_days: ['revenue', 'ocf'], inventory_days: ['revenue', 'gross_margin'], debt_to_equity: ['interest_cover', 'current_ratio'], interest_cover: ['debt_to_equity', 'operating_margin'], current_ratio: ['debt_to_equity', 'ocf'],
  market_cap: ['pe', 'pb'], pe: ['pb', 'fcf_yield', 'net_income'], pb: ['pe', 'roe'], implied_fcf_growth: ['fcf_yield', 'fcf', 'revenue_cagr_3y'],
  beneish_m: ['accruals_ratio', 'ocf_to_net_income', 'piotroski_f'], piotroski_f: ['beneish_m', 'altman_z'], altman_z: ['debt_to_equity', 'interest_cover', 'current_ratio'],
  nim: ['cost_of_funds', 'casa'], gross_npa: ['net_npa', 'provision_coverage', 'credit_cost'], net_npa: ['gross_npa', 'provision_coverage'], provision_coverage: ['gross_npa', 'net_npa'],
  capital_adequacy: ['gross_npa', 'roe'], casa: ['cost_of_funds', 'nim'], cost_of_funds: ['nim', 'casa'], credit_cost: ['gross_npa', 'provision_coverage'], promoter_holding: ['promoter_pledge'], promoter_pledge: ['promoter_holding'],
};

/** Subjects without a figure of their own. `text` finds the sentences that speak about them. */
const TOPICS: { asks: RegExp; metrics: string[]; text: RegExp }[] = [
  { asks: /\brisks?\b|\bworr\w*\b|\b(?:go|goes|going|went)\s+wrong\b|\bdangers?\b|\bthreats?\b|\bred\s+flags?\b|\bkhatra\b/i, metrics: ['debt_to_equity', 'interest_cover', 'current_ratio', 'altman_z', 'gross_npa', 'net_npa', 'capital_adequacy'], text: /\brisks?\b|\bdepend\w*\b|\brel(?:y|ies)\b|\bconcentrat\w*\b|\baffect\w*\b|\btariffs?\b|\bcompetit\w*\b/i },
  { asks: /\bmargins?\b/i, metrics: ['gross_margin', 'operating_margin', 'net_margin', 'nim'], text: /\bmargins?\b/i },
  { asks: /\b(?:grow\w*|grew|growth)\b/i, metrics: ['revenue_growth_yoy', 'profit_growth_yoy', 'revenue_cagr_3y', 'profit_cagr_3y'], text: /\b(?:grew|grow\w*|increas\w*|decreas\w*)\b/i },
  { asks: /\breturns?\b(?!\s+(?:policy|product))/i, metrics: ['roce', 'roe', 'roic', 'roa'], text: /\breturn\s+on\b/i },
  { asks: /\b(?:safe|solvent|balance\s+sheet|survive)\b/i, metrics: ['debt_to_equity', 'interest_cover', 'current_ratio', 'altman_z', 'capital_adequacy'], text: /\bdebt\b|\bborrowings?\b|\bliquidity\b/i },
];
export const isRiskQuestion = (question: string): boolean => TOPICS[0].asks.test(question);

const DEFAULTS = { GENERAL: ['revenue', 'net_income', 'roce', 'operating_margin', 'ocf', 'debt_to_equity'], BANK: ['net_income', 'nim', 'gross_npa', 'net_npa', 'capital_adequacy', 'casa'], NBFC: ['net_income', 'nim', 'gross_npa', 'net_npa', 'capital_adequacy', 'cost_of_funds'], INSURER: ['revenue', 'net_income', 'roe', 'net_margin'] };
export const overviewMetrics = (entityType: InstrumentRef['entityType']): string[] => DEFAULTS[entityType];

const applies = (key: string, entityType: InstrumentRef['entityType']) => (METRIC_BY_KEY.get(key)?.appliesTo as readonly string[] | undefined)?.includes(entityType) ?? false;
/** The figures a question is about: `asked` were named, `keys` adds the ones that help to read them. Both are empty when it is about something else. */
export function topicMetrics(question: string, entityType: InstrumentRef['entityType']): { asked: string[]; keys: string[] } {
  const named = METRICS.map((m) => m.key).filter((k) => METRIC_WORDS[k]?.test(question));
  // "Gross margin" also contains "margin". A named measure wins over the wider word.
  const specific = named.filter((k) => !(k === 'net_margin' && !/\bnet\s+(?:profit\s+)?margins?\b/i.test(question)) && !(k === 'net_income' && named.includes('profit_growth_yoy')) && !(k === 'revenue' && named.includes('revenue_growth_yoy')));
  const byTopic = TOPICS.filter((t) => t.asks.test(question) && !(t.metrics.includes('gross_margin') && named.some((k) => k !== 'net_margin' && t.metrics.includes(k)))).flatMap((t) => t.metrics);
  const asked = [...new Set([...specific, ...byTopic])].filter((k) => applies(k, entityType));
  const keys = [...new Set([...asked, ...specific.flatMap((k) => RELATED[k] ?? [])])].filter((k) => applies(k, entityType)).slice(0, 8);
  return { asked: specific.filter((k) => applies(k, entityType)), keys };
}

/** In the order they were asked for. */
export const inAskedOrder = (question: string, keys: readonly string[]): string[] => { const at = (k: string) => { const i = question.search(METRIC_WORDS[k] ?? /$/); return i < 0 ? Infinity : i; }; return keys.map((k) => ({ k, i: at(k) })).sort((a, b) => a.i - b.i).map((x) => x.k); };

const list = (words: string) => new Set(words.split(' '));
/** Never part of a company name in a question. */
export const GRAMMAR = list('a about against ago all am an and any are as at be been best better between but by can could did do does doing down for from get give had has have hold how i if in is it its last latest look me more most much my new not of on or our over owe show should since so some tell than that the their them there these they this to up us was we were what when where which who why will with worry year years you your buy sell kya kitna kitni kitne hai ka ki ke ko mein main compare versus vs');
/** Words of a question that say nothing about what to look for in a document. */
export const EMPTY = list('between both two three four five six ten advice advise annual better biggest business buying cheap company companies compared describe described doing enough evidence explain expensive figure figures filing filings find flag flags give go good grown happened hold holding important invest investing investment know latest long main many mean money next number numbers past people performance performing please quarter reason reasons recent report reported reports result results right said say saying says selling share shares show shows stock stocks suggest think thing things time today understand would wrong years accha achha kaisa kaisi karna kharidna kharid lena bechna paisa');
/** Different words for one thing, so a question in everyday English finds the accountant's word. */
const SAME: [RegExp, string][] = [
  [/^(?:sales?|revenues?|turnover)$/, 'sales|revenue'], [/^(?:profits?|earnings?|munafa|income)$/, 'profit|income|earnings'], [/^(?:debts?|loans?|borrow\w*|karza?|leverage)$/, 'debt|borrowing|notes|commercial paper'], [/^(?:grow\w*|grew|growth|chang\w*|ris(?:e|en|ing)|rose|fall\w*|fell|increas\w*|decreas\w*|declin\w*)$/, 'increased|decreased|grew|declined|fell|rose|higher|lower'],
  [/^(?:cash|flows?)$/, 'cash'], [/^(?:margins?)$/, 'margin'], [/^(?:lawsuits?|legal|court|litigation)$/, 'legal|litigation|lawsuit|court'], [/^(?:customers?|clients?)$/, 'customer|client'], [/^(?:competitors?|competition|rivals?)$/, 'compet'], [/^suppl(?:y|ier|iers)$/, 'supplier|outsourcing partner|single-source'], [/^(?:depend\w*|rel(?:y|ies|iant))$/, 'depend|relies|rely|concentrated'], [/^(?:spend\w*|spent|expenses?|costs?)$/, 'spend|expense|cost'], [/^(?:employees?|staff|workers?)$/, 'employee|workforce'], [/^(?:buybacks?|repurchase\w*)$/, 'repurchase'],
];
export interface Term { word: string; find: RegExp; /** Says how something moved, not what. Never enough alone. */ movement: boolean }
/** What to look for in the filings: the words of the question without its grammar and without the company's own name. */
export function searchTerms(question: string, names: readonly string[]): Term[] {
  const own = new Set(names.join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u));
  const words = question.toLowerCase().replace(/\br\s?&\s?d\b/g, 'research').replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}-]+/u).filter((w) => w.length > 2 && !GRAMMAR.has(w) && !EMPTY.has(w) && !own.has(w) && !/^\d+$/.test(w));
  const terms = new Map<string, Term>();
  for (const w of words) {
    const same = SAME.find(([p]) => p.test(w))?.[1] ?? w.replace(/(?:ies|es|s)$/, '').replace(/[^\p{L}\p{N}-]/gu, '');
    if (same.length >= 3) terms.set(same, { word: same, find: new RegExp(`\\b(?:${same})`, 'i'), movement: same.startsWith('increased') });
  }
  return [...terms.values()].slice(0, 8);
}
/** Finds passages for "what could go wrong", which names nothing itself. */
export const RISK_QUERY = 'risk depends suppliers concentrated tariffs competition regulation customers single source';
export const topicText = (question: string): RegExp[] => TOPICS.filter((t) => t.asks.test(question)).map((t) => t.text);
