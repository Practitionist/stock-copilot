import type { ParsedScreen, ScreenQuery } from '../../../contracts/screener.ts';
import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { displayValue, type Currency } from '../evidence/format.ts';
import { NOT_PAID } from '../evidence/topics.ts';
import { normaliseText } from '../validation/grounding.ts';
import { HIGH, LENDER_KEYS, LENDER_WORDS, LOW, PHRASES, SIZE_WORDS, UNSUPPORTED, type Filter } from './vocabulary.ts';

/** Growth over several years is worked out from "growth" plus the number of years, so it is not listed here. */
const NAMES: [string, string][] = [
  ['revenue_growth_yoy', '(?:revenue|sales|turnover|topline)\\s+(?:growth|cagr)(?:\\s+(?:yoy|year on year))?'], ['profit_growth_yoy', '(?:net\\s+)?(?:profits?|earnings|pat)\\s+(?:growth|cagr)(?:\\s+(?:yoy|year on year))?'],
  ['nim', 'net\\s+interest\\s+margins?|nims?'], ['gross_margin', 'gross\\s+margins?'], ['net_margin', 'net\\s+(?:profit\\s+)?margins?|npm|profit\\s+margins?'], ['operating_margin', 'operating\\s+(?:profit\\s+)?margins?|opm|margins?'],
  ['roce', 'roce|returns?\\s+on\\s+capital(?:\\s+employed)?'], ['roe', 'roe|returns?\\s+on\\s+equity'], ['roic', 'roic'], ['roa', 'roa|returns?\\s+on\\s+assets'],
  ['fcf_yield', '(?:free\\s+cash\\s+flow|fcf)\\s+yield'], ['fcf', 'free\\s+cash\\s?flows?|fcf'], ['ocf_to_ebitda', 'cash\\s+conversion'], ['ocf', '(?:operating\\s+cash\\s?flows?|cash\\s+from\\s+operations|ocf|cash\\s?flows?)'],
  ['receivable_days', 'receivables?(?:\\s+days)?|debtor\\s+days'], ['inventory_days', 'inventory\\s+days|stock\\s+days'],
  ['debt_to_equity', 'debt\\s*(?:to|\\/|-)\\s*equity(?:\\s+ratio)?|d\\s*\\/\\s*e(?:\\s+ratio)?|debt|leverage|karz[a]?|borrowings?'], ['interest_cover', 'interest\\s+cover(?:age)?(?:\\s+ratio)?'], ['current_ratio', 'current\\s+ratio'],
  ['market_cap', 'market\\s?cap(?:itali[sz]ation)?|m\\s?cap|market\\s+value'], ['pe', 'p\\s*\\/?\\s*e(?:\\s+(?:ratio|multiple))?|price\\s+to\\s+earnings'], ['pb', 'p\\s*\\/?\\s*b(?:\\s+ratio)?|price\\s+to\\s+book'],
  ['beneish_m', 'beneish(?:\\s+m-?score)?|m-?score'], ['piotroski_f', 'piotroski(?:\\s+f?-?score)?|f-?score'], ['altman_z', 'altman(?:\\s+z?-?score)?|z-?score'], ['accruals_ratio', 'accruals?(?:\\s+ratio)?'],
  ['net_npa', `net\\s+${NOT_PAID}|nnpas?`], ['gross_npa', `gross\\s+${NOT_PAID}|gnpas?`], ['net_npa', NOT_PAID], ['provision_coverage', 'provision\\s+coverage(?:\\s+ratio)?|pcr'],
  ['capital_adequacy', 'capital\\s+adequacy(?:\\s+ratio)?|crar'], ['casa', 'casa(?:\\s+ratio)?'], ['cost_of_funds', 'cost\\s+of\\s+funds?'], ['credit_cost', 'credit\\s+costs?'],
  ['promoter_pledge', '(?:promoter\\s+)?(?:share\\s+)?pledg(?:e|ed|ing)(?:\\s+shares)?'], ['promoter_holding', 'promoters?\\s+(?:holding|stake|ownership)'],
  ['revenue', 'revenue|sales|turnover'], ['net_income', 'net\\s+(?:profit|income)|profits?|pat|earnings'],
];
const PATTERNS = NAMES.map(([key, source]) => ({ key, pattern: new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, 'giu') }));

interface Mention { key: string; start: number; end: number }
/** Longest name first, so "net interest margin" is not read as "margin". */
function mentionsIn(text: string): Mention[] {
  const all = PATTERNS.flatMap(({ key, pattern }, order) => [...text.matchAll(pattern)].map((m) => ({ key, order, start: m.index, end: m.index + m[0].length })));
  const taken: Mention[] = [];
  for (const m of all.sort((a, b) => b.end - b.start - (a.end - a.start) || a.order - b.order)) if (!taken.some((t) => m.start < t.end && t.start < m.end)) taken.push({ key: m.key, start: m.start, end: m.end });
  return taken.sort((a, b) => a.start - b.start);
}

const SCALE = String.raw`hundred|thousand|k|lakhs?|crores?|cr|million|mn|m|billion|bn|b|trillion|tn`;
const UNIT = String.raw`%|per\s?cent|percent|times|x|days|(?:${SCALE})(?:\s+(?:${SCALE}))*`;
const amount = (n: string) => String.raw`(?<cur${n}>₹|rs\.?|inr|us\$|\$|usd)?\s*(?<num${n}>-?\d[\d,]*(?:\.\d+)?)\s*(?<unit${n}>${UNIT})?(?![\p{L}\p{N}])(?:\s*(?<post${n}>rupees?|inr|dollars?|usd)\b)?`;
const NUMBER = new RegExp(amount(''), 'iu');
const NUMBERS = new RegExp(amount(''), 'giu');
const RANGE = new RegExp(String.raw`(?:between\s+|from\s+)?${amount('A')}\s*(?:to|-|–|and)\s*${amount('B')}`, 'iu');
const MULTIPLIER: Record<string, number> = { hundred: 1e2, thousand: 1e3, k: 1e3, lakh: 1e5, crore: 1e7, cr: 1e7, million: 1e6, mn: 1e6, m: 1e6, billion: 1e9, bn: 1e9, b: 1e9, trillion: 1e12, tn: 1e12 };
/** "50 thousand crore" multiplies. Null when the unit is not a scale at all. */
const scaleOf = (unit: string): number | null => unit.toLowerCase().trim().split(/\s+/).reduce<number | null>((n, w) => { const by = MULTIPLIER[w.replace(/^(lakh|crore)s$/, '$1')]; return n === null || by === undefined ? null : n * by; }, 1);
const COMPARATORS: [RegExp, Filter['operator']][] = [
  [/(?:>=|≥|\bat\s+least\b|\bminimum(?:\s+of)?\b|\bmin\b\.?|\bor\s+(?:more|higher|above)\b|\bkam\s+se\s+kam\b|(?<=[\d%a-z])\s?\+|\bplus\b)/iu, 'GTE'],
  [/(?:<=|≤|\bat\s+most\b|\bmaximum(?:\s+of)?\b|\bmax\b\.?|\bup\s*to\b|\bor\s+(?:less|lower|below)\b|\bwithin\b)/iu, 'LTE'],
  [/(?:>|\babove\b|\bover\b|\bmore\s+than\b|\bgreater\s+than\b|\bhigher\s+than\b|\bexceed(?:s|ing)?\b|\bbigger\s+than\b|\blarger\s+than\b|\bbeyond\b|\bse\s+(?:zyada|jyada|upar|adhik|jada)\b)/iu, 'GT'],
  [/(?:<|\bbelow\b|\bunder\b|\b(?:less|fewer)\s+than\b|\blower\s+than\b|\bsmaller\s+than\b|\bse\s+(?:kam|neeche|niche)\b)/iu, 'LT'],
];
const OPPOSITE = { GT: 'LTE', GTE: 'LT', LT: 'GTE', LTE: 'GT' } as const;
/** Every way to say "not" that we know. A negated request is either turned round or reported, never read as if the word were missing. */
const NOT = String.raw`not|never|no|neither|nor|non|without|exclud(?:e|es|ing)|except|avoid(?:ing)?|cannot|(?:is|are|do|does|did|has|have|was|were|should|must|ca|wo)n['’]?t`;
const NEGATIONS = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${NOT})(?![\p{L}\p{N}])`, 'giu');
/** Hindi puts it after the comparison: "20 se zyada nahi". */
const NEGATION_AFTER = /\bnah[ie]+n?\b/i;
export const isNegated = (text: string): boolean => new RegExp(NEGATIONS.source, 'iu').test(text) || NEGATION_AFTER.test(text);
const ENDS_NEGATED = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${NOT})[\s-]+(?:(?:any|all|the|a|an|is|are|be|being|which|that|companies|stocks|firms|shares|from|very)\s+)*$`, 'iu');

/** The comparison in a clause with any "not" applied. Null when none is stated, `unclear` when the negation cannot be placed safely. */
function comparison(text: string): { operator: Filter['operator'] | null; negated: boolean } | 'unclear' {
  const found = COMPARATORS.flatMap(([pattern, operator]) => { const m = pattern.exec(text); return m ? [{ operator, at: m.index }] : []; })[0] ?? null;
  const nots = [...text.matchAll(NEGATIONS)];
  const after = NEGATION_AFTER.test(text);
  if (nots.length + (after ? 1 : 0) === 0) return { operator: found?.operator ?? null, negated: false };
  if (!found || nots.length + (after ? 1 : 0) > 1 || (nots[0] && nots[0].index > found.at)) return 'unclear';
  return { operator: OPPOSITE[found.operator], negated: true };
}
const HIGH_WORDS = /\b(?:high|good|strong|healthy|great|excellent|solid|decent|big|zyada|accha|achha|acchi|achhi|badhiya|fast)\b/i;
const LOW_WORDS = /\b(?:low|lower|less|small|little|minimal|limited|reasonable|kam|clean|manageable)\b/i;
const NONE_WORDS = /\b(?:no|zero|nil|without|nahi|nahin)\b/i;
const RANK_WORDS = /\b(?:highest|top|best|largest|biggest|lowest|smallest|sort(?:ed)?\s+by|sabse\s+(?:zyada|kam|accha|acchi))\b/i;
const STEADY = /\b(?:consistent(?:ly)?|steady|steadily|stable|every\s+year|year\s+after\s+year|lagatar)\b/i;
const YEARS = /(?:\b(?:for|over|in|since)\s+)?(?:\b(?:the\s+)?(?:last|past|pichle)\s+)?\b(\d{1,2}|two|three|four|five|ten)[-\s]?(?:yrs?|years?|saal(?:on)?)\b(?:\s+(?:average|avg|se|mein|ka|ki))?/i;
const COUNT: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, ten: 10 };
const CHANGE = ' You can change this.';

const SALES = '(?:revenues?|sales|turnover|topline)';
const PROFIT = '(?:net\\s+profits?|profits?|earnings|pat|munafa)';
const GROWING = '(?:grow(?:ing|s|n)?|grew|increas(?:ing|es|ed)|rising|badhta|badhti|badh\\s+(?:raha|rahi|rahe))';
/** Rewrites the many ways to say "profit growth" into those two words. */
function canonicalGrowth(text: string): string {
  const name = (s: string) => (new RegExp(SALES, 'i').test(s) ? 'sales growth' : 'profit growth');
  const one = `(${SALES}|${PROFIT})`;
  return text
    .replace(new RegExp(`\\b${GROWING}\\s+(?:their\\s+|its\\s+)?${one}\\s+(?:and|&)\\s+${one}(?!\\s+(?:growth|margins?))`, 'gi'), (_, a: string, b: string) => `${a} and ${b} growth`)
    .replace(new RegExp(`\\b${GROWING}\\s+(?:their\\s+|its\\s+)?${one}(?!\\s+(?:growth|margins?))`, 'gi'), (_, a: string) => name(a))
    .replace(new RegExp(`\\b${one}\\s+(?:is\\s+|are\\s+|has\\s+|have\\s+|been\\s+)*(?:(consistently|steadily)\\s+)?${GROWING}(?:\\s+(?:at|by))?\\b`, 'gi'), (_, a: string, how?: string) => `${how ? `${how} ` : ''}${name(a)}`)
    .replace(new RegExp(`\\b(?:growth|increase)\\s+in\\s+(?:the\\s+|its\\s+)?${one}`, 'gi'), (_, a: string) => name(a))
    // "Sales and profit growth above 15%" asks for both, with the same number.
    .replace(new RegExp(`\\b${one}\\s+(?:and|&)\\s+(${SALES}|${PROFIT})\\s+(?:growth|cagr)\\b([^,;]*?)(?=,|;|$|\\s(?:and|with|but|aur)\\s)`, 'gi'), (_, a: string, b: string, tail: string) => `${name(a)}${tail}, ${name(b)}${tail}`);
}

function toValue(key: string, num: string, unitRaw: string | undefined, cur: string | undefined): number | string {
  const metric = METRIC_BY_KEY.get(key)!;
  const base = Number(num.replace(/,/g, ''));
  const unit = (unitRaw ?? '').toLowerCase().trim();
  const isPercent = /^(?:%|per\s?cent)$/.test(unit);
  const scale = unit ? scaleOf(unit) : null;
  if (metric.unit === 'currency') return isPercent || unit === 'x' || unit === 'times' || unit === 'days' ? `${metric.label} is an amount, not a ${isPercent ? 'percentage' : 'ratio'}` : Number((base * (scale ?? 1)).toPrecision(15));
  if (cur || scale) return `${metric.label} is not an amount of money`;
  if (metric.unit === 'ratio' && isPercent) return base / 100;
  if (metric.unit !== 'percent' && isPercent) return `${metric.label} is not a percentage`;
  return base;
}
const label = (key: string) => METRIC_BY_KEY.get(key)!.label;
/** A filter in words. An amount always carries its currency. */
export function describeFilter(f: Filter, currency: Currency | null): string {
  const { unit } = METRIC_BY_KEY.get(f.metricKey)!;
  const value = unit === 'currency' && currency ? displayValue(f.value, 'currency', currency) : displayValue(f.value, unit === 'percent' ? 'percent' : 'count');
  return `${label(f.metricKey)} ${{ GTE: 'at least', LTE: 'at most', GT: 'above', LT: 'below' }[f.operator]} ${value}`;
}

const CURRENCY_OF = { IN: 'INR', US: 'USD' } as const;
const COUNTRY_OF = { INR: 'IN', USD: 'US' } as const;
const MONEY = { INR: 'rupees', USD: 'dollars' } as const;
/** The currency an amount names, by symbol, by word, or by counting in lakh and crore. */
function currencyIn(cur?: string, unit?: string, post?: string): Currency | null {
  const named = `${cur ?? ''} ${post ?? ''}`;
  if (/\$|usd|dollar/i.test(named)) return 'USD';
  return /₹|rs|inr|rupee/i.test(named) || /lakh|crore|\bcr\b/i.test(unit ?? '') ? 'INR' : null;
}

const FILLER = 'and|with|having|that|have|has|whose|where|which|are|is|a|an|the|of|in|at|by|for|but|also|show|me|find|list|all|get|give|some|any|want|i|looking|need|please|their|its|very|only|jinka|jinki|jiska|jiski|jisme|jo|wali|wale|wala|ki|ka|ke|ko|mein|aur|hai|hain|ho|dikhao|batao|chahiye|ones?|names?';
const LEADING = new RegExp(`^(?:[\\s,;.]|(?:${FILLER})(?![\\p{L}\\p{N}]))+`, 'iu');
const TRAILING = new RegExp(`(?:[\\s,;.?!]|(?<![\\p{L}\\p{N}])(?:${FILLER}))+$`, 'iu');
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(LEADING, '').replace(TRAILING, '').trim();

/** "high ROCE low debt" holds two requests. Words directly in front of a measure belong to it. */
const MODIFIER = /(?:\b(?:high|good|strong|healthy|great|excellent|solid|decent|big|fast|low|less|small|little|minimal|limited|reasonable|clean|manageable|zyada|kam|accha|acchi|no|zero|nil|without|not|never|neither|nor|exclud(?:e|ing)|except|avoid(?:ing)?|(?:is|are|do|does)n['’]?t|highest|lowest|top|best|largest|biggest|smallest|consistent(?:ly)?|steady|steadily|stable|(?:more|less)\s+than|at\s+least|above|below|over|under|sabse)\s+|-?\d[\d,.]*\s*(?:%|percent)\s*\+?\s*)+$/i;
function segments(clause: string): string[] {
  const found = mentionsIn(clause);
  if (found.length < 2) return [clause];
  const cuts = found.slice(1).map((m, i) => { const gap = clause.slice(found[i].end, m.start); const own = MODIFIER.exec(gap); return own ? m.start - own[0].length : m.start; });
  return [0, ...cuts].map((from, i) => clause.slice(from, cuts[i] ?? clause.length)).map((s) => s.trim()).filter(Boolean);
}

/**
 * Reads the phrases people type into a screener. A vague word gets a default that is spelled out in
 * `understood`; a word with no sensible default, and everything else we could not read, is reported.
 */
export function parseScreenByRules(raw: string, market: ScreenQuery['country'] = 'ALL'): ParsedScreen {
  // The dot in "Rs. 500" would end the sentence.
  let rest = normaliseText(raw).replace(/\s+/g, ' ').replace(/\brs\.?\s*(?=\d)/gi, '₹').trim();
  const understood: string[] = [];
  const notUnderstood: string[] = [];
  const filters: Filter[] = [];
  let asked: ScreenQuery['country'] | null = null;
  let sort: ScreenQuery['sort'];
  let lenders: string | null = null;

  const add = (list: readonly Filter[], words: string) => {
    const fresh = list.filter((f) => !filters.some((o) => o.metricKey === f.metricKey && o.operator === f.operator && o.value === f.value));
    if (fresh.length) { filters.push(...fresh); understood.push(words); }
  };
  const take = (pattern: RegExp, onMatch: (m: RegExpExecArray) => void) => {
    const m = pattern.exec(rest);
    if (!m) return;
    const before = rest.slice(0, m.index);
    const not = ENDS_NEGATED.exec(before);
    if (not) notUnderstood.push(`${not[0].trim()} ${m[0].trim()}: we cannot leave these out yet`); else onMatch(m);
    rest = `${not ? before.slice(0, not.index) : before} , ${rest.slice(m.index + m[0].length)}`;
  };
  take(/\b(?:indian?|nse|bse|bharat(?:iya)?)\b(?:\s+listed)?/i, () => { asked = 'IN'; understood.push('Indian companies'); });
  take(/\b(?:u\.?s\.?a?|american|nasdaq|nyse)\b(?=\s+(?:listed|stocks?|compan)|\s*$|\s*,|\s+with)/i, () => { asked = asked === 'IN' ? 'ALL' : 'US'; understood.push('US companies'); });

  // An amount is compared with accounts in its own currency, in whichever country the share trades.
  const named = new Set([...rest.matchAll(NUMBERS)].flatMap(({ groups: g }) => currencyIn(g?.cur, g?.unit, g?.post) ?? []));
  const sizes = SIZE_WORDS.test(rest);
  if (named.size === 0 && sizes && (asked ?? market) !== 'US') named.add('INR');
  const [only] = named.size === 1 ? named : [];
  // No US company we list reports in rupees, so that pair is refused instead of finding nothing.
  const own = only && !(asked === 'US' && only === 'INR') ? only : null;
  let country: ScreenQuery['country'] = asked ?? (own && COUNTRY_OF[own] !== market ? 'ALL' : market);
  const currency = (): Currency | null => own ?? (country === 'ALL' ? null : CURRENCY_OF[country]);
  /** Adds filters whose amounts are in `own` currency, or says why it cannot. Zero is the same in every currency. */
  let usedAmount = false;
  const addAmounts = (list: readonly Filter[], own: Currency | null, words: (c: Currency | null) => string, wanted: string) => {
    const money = list.some((f) => METRIC_BY_KEY.get(f.metricKey)!.unit === 'currency' && f.value !== 0);
    if (money && named.size > 1 && (asked === null || asked === 'ALL') && market === 'ALL') { notUnderstood.push(`${wanted}: one screen can use amounts in rupees or in dollars, not both`); return; }
    if (money && !currency()) { notUnderstood.push(`${wanted}: say ₹ or $, or choose India or the United States first`); return; }
    if (money && own && own !== currency()) { notUnderstood.push(`${wanted}: this amount is in ${MONEY[own]}, and the screen is for ${country === 'IN' ? 'Indian' : 'US'} companies. We do not convert between currencies`); return; }
    if (money) usedAmount = true;
    add(list, words(currency()));
  };
  for (const p of PHRASES) take(p.pattern, (m) => addAmounts(p.filters, 'INR', () => `${p.words}.${CHANGE}`, m[0].trim()));
  take(LENDER_WORDS, (m) => { lenders = m[0]; });
  for (const [pattern, why] of UNSUPPORTED) take(pattern, (m) => { notUnderstood.push(`${m[0].trim()}: ${why}`); });
  rest = canonicalGrowth(rest);

  const clauses = rest
    // A range holds an "and" of its own.
    .replace(/(between\s+\S+(?:\s+(?:lakh|crores?|cr|million|billion|%|percent))*)\s+and\s+/gi, '$1 to ')
    .split(/\s*(?:,(?!\d)|;|\.(?=\s|$)|\b(?:and|but|with|having|whose|where|which|aur|jinka|jinki|jiska|jiski|jisme)\b|&|\b(?:compan(?:y|ies)|firms?|business(?:es)?|stocks|stock(?!\s+days)|shares(?=\s*(?:$|,)))\b)\s*/i)
    .flatMap((c) => segments(c.trim())).filter(Boolean);

  let dangling = false;
  for (const part of clauses) {
    const bare = tidy(part).replace(NEGATIONS, '').trim();
    // "Excluding companies with ROE above 20" is cut after "excluding". The word belongs to what follows it.
    if (!bare.replace(LEADING, '') && new RegExp(NEGATIONS.source, 'iu').test(part)) { dangling = true; continue; }
    const clause = dangling ? `not ${part}` : part;
    dangling = false;
    const years = YEARS.exec(clause);
    const span = years ? (COUNT[years[1].toLowerCase()] ?? Number(years[1])) : null;
    const text = years ? `${clause.slice(0, years.index)} ${clause.slice(years.index + years[0].length)}` : clause;
    const mention = mentionsIn(text)[0];
    const steady = STEADY.test(text);
    if (!mention) {
      if (steady && /\bgrow(?:th|ing)\b/i.test(text)) {
        const value = Number(NUMBER.exec(text)?.groups?.num ?? 10);
        add([{ metricKey: 'revenue_cagr_3y', operator: 'GTE', value }, { metricKey: 'profit_cagr_3y', operator: 'GTE', value }], `Consistent growth: sales and profit both up ${value}% or more a year over three years. We do not check each year.${CHANGE}`);
        continue;
      }
      const left = tidy(clause);
      // "High" left over from "high dividend yield" says nothing by itself.
      if (left.replace(new RegExp(`${HIGH_WORDS.source}|${LOW_WORDS.source}`, 'gi'), '').trim()) notUnderstood.push(/\bgrow(?:th|ing)\b/i.test(left) ? `${left}: say what should grow, for example "profit growth above 15%"` : left);
      continue;
    }

    let key = mention.key;
    const wanted = tidy(clause);
    if (key === 'revenue_growth_yoy' || key === 'profit_growth_yoy') {
      const sales = key === 'revenue_growth_yoy';
      const several = span ?? (steady || /cagr/i.test(text) ? 3 : 1);
      if (several === 3) key = sales ? 'revenue_cagr_3y' : 'profit_cagr_3y';
      else if (several === 5 && sales) key = 'revenue_cagr_5y';
      else if (several !== 1) { notUnderstood.push(`${wanted}: we have ${sales ? 'sales growth over one, three and five years' : 'profit growth over one and three years'}`); continue; }
    } else if (span !== null && span > 1) notUnderstood.push(`${years![0].trim()}: ${label(key)} is checked for the latest year only`);

    const outside = `${text.slice(0, mention.start)} ${text.slice(mention.end)}`;
    const compared = comparison(outside);
    const range = RANGE.exec(outside)?.groups;
    if (range) {
      if (isNegated(outside)) { notUnderstood.push(`${wanted}: we cannot leave out a range. Say "below" or "above" one number`); continue; }
      const low = toValue(key, range.numA, range.unitA ?? range.unitB, range.curA);
      const high = toValue(key, range.numB, range.unitB, range.curB ?? range.curA);
      if (typeof low !== 'number' || typeof high !== 'number') { notUnderstood.push(`${wanted}: ${typeof low === 'string' ? low : high}`); continue; }
      const pair: Filter[] = [{ metricKey: key, operator: 'GTE', value: Math.min(low, high) }, { metricKey: key, operator: 'LTE', value: Math.max(low, high) }];
      addAmounts(pair, currencyIn(range.curA ?? range.curB, `${range.unitA ?? ''} ${range.unitB ?? ''}`, range.postB ?? range.postA), (c) => pair.map((f) => describeFilter(f, c)).join(' and '), wanted);
      continue;
    }
    const number = NUMBER.exec(outside)?.groups;
    if (number) {
      const value = toValue(key, number.num, number.unit, number.cur);
      if (typeof value === 'string') { notUnderstood.push(`${wanted}: ${value}`); continue; }
      if (compared === 'unclear') { notUnderstood.push(`${wanted}: we could not tell what the "not" applies to. Say "above" or "below" instead`); continue; }
      const better = METRIC_BY_KEY.get(key)!.higherIsBetter;
      // "ROCE 20%" and "15% profit growth" mean at least; "debt to equity 0.5" means at most.
      const growth = /growth|cagr/.test(key);
      const stated = compared.operator ?? (better === true ? 'GTE' : better === false ? 'LTE' : null);
      if (!stated) { notUnderstood.push(`${wanted}: say above or below, for example "${label(key)} below ${number.num}"`); continue; }
      // "Growing over 15%" is read as 15% or more, which is what people mean by it.
      const f: Filter = { metricKey: key, operator: growth && stated === 'GT' && !compared.negated ? 'GTE' : stated, value };
      addAmounts([f], currencyIn(number.cur, number.unit, number.post), (c) => describeFilter(f, c), wanted);
      continue;
    }
    if (isNegated(outside) && (!NONE_WORDS.test(outside) || HIGH_WORDS.test(outside) || LOW_WORDS.test(outside) || RANK_WORDS.test(outside))) { notUnderstood.push(`${wanted}: say it with a number, for example "${label(key)} below 10"`); continue; }
    if (RANK_WORDS.test(outside) && !sort) {
      if (METRIC_BY_KEY.get(key)!.unit === 'currency' && !currency()) { notUnderstood.push(`${wanted}: choose India or the United States first. Rupees and dollars have no common order`); continue; }
      sort = { metricKey: key, direction: /lowest|smallest|sabse\s+kam/i.test(outside) ? 'asc' : 'desc' };
      understood.push(`Sorted by ${label(key)}, ${sort.direction === 'desc' ? 'highest' : 'lowest'} first`);
      continue;
    }
    if (NONE_WORDS.test(outside)) { add([{ metricKey: key, operator: 'LTE', value: 0 }], `No ${label(key).toLowerCase()}`); continue; }
    if (steady && /cagr/.test(key)) { add([{ metricKey: key, operator: 'GTE', value: 10 }], `Consistent ${key.startsWith('revenue') ? 'sales' : 'profit'} growth: 10% or more a year over ${span === 5 ? 'five' : 'three'} years. We do not check each year.${CHANGE}`); continue; }
    const vague = LOW_WORDS.test(outside) ? LOW[key] : HIGH_WORDS.test(outside) ? HIGH[key] : undefined;
    if (vague) { add([vague.filter], `${vague.words}.${CHANGE}`); continue; }
    notUnderstood.push(`${wanted}: add a number, for example "${label(key)} ${METRIC_BY_KEY.get(key)!.higherIsBetter === false ? 'below' : 'above'} 10"`);
  }
  if (dangling) notUnderstood.push('We could not tell what should be left out.');
  // Nothing used the amount, so it says nothing about the market.
  if (own && !usedAmount) country = asked ?? market;
  const ofAmounts = usedAmount && own && !(country !== 'ALL' && CURRENCY_OF[country] === own) ? own : null;
  if (ofAmounts) understood.push(`Only companies whose accounts are in ${MONEY[ofAmounts]}, because the amount is in ${MONEY[ofAmounts]}`);
  if (lenders) {
    if (filters.some((f) => LENDER_KEYS.has(f.metricKey))) understood.push('Banks and other lenders: only they report these measures');
    else notUnderstood.push(`${lenders}: choose the sector from the sector list, or add a lender measure such as "net bad loans below 1%"`);
  }
  if (filters.length > 12) notUnderstood.push('We can use 12 filters at most, so the last ones were left out.');
  return { query: { country, ...(ofAmounts ? { currency: ofAmounts } : {}), sectors: [], filters: filters.slice(0, 12), ...(sort ? { sort } : {}), page: 1, pageSize: 25 }, understood, notUnderstood };
}
