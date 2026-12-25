import type { CompanySpot } from './comparison.ts';
import { yearsIn } from './comparison.ts';
import { DOWN_WORDS } from './direction.ts';
import type { Fact } from './factsheet.ts';
import { findTerms } from './terms.ts';

/**
 * What a company is said to be, with no figure in the sentence: "made a loss", "is debt free". The words are plain and the
 * measure is cited, so only the sign of that figure can tell that it is false.
 * "Reported a profit" is such a claim. "The reported profit" only names a figure.
 */
const DID = '(?:ma(?:de?|kes?|king)|post(?:s|ed|ing)?|(?:report|record)(?:s|ed|ing)?(?=\\s+(?:an?|no|any|its|another)\\b)|book(?:s|ed|ing)?|suffer(?:s|ed|ing)?|incur(?:s|red|ring)?|r[au]n(?:s|ning)?|(?:went|go(?:es|ing)?|gone|slip(?:s|ped|ping)?|fell|fall(?:s|en|ing)?|sw[iu]ng|turn(?:s|ed|ing)?|stay(?:s|ed)?)|is|are|was|were|be|been|has|have|had)';
const FILLER = '(?:\\s+(?:not|at|in|into|to|an?|any|no|its|the|first|net|big|huge|small|heavy|large|annual|overall|full-year|yearly|after-tax))*\\s+';
/** Any loss that is spoken of is one of the whole company, unless it says of what. "A loss of customers" and "loan losses" are something else. */
const LOSS = /(?<!\b(?:credit|loans?|impairment|expected|exchange|forex|currency|stop|tax|trading|inventory|profits?\s+(?:or|and|&))[\s-]+)\bloss(?:es)?\b(?!\s+(?:account|statement|absor\w+|allowances?|rates?)|\s+of\s+(?!₹|\$|rs|\d))|\bnet\s+loss(?:es)?\b|\bloss(?:es)?\s+of\s+[^.;]{0,50}\b(?:was|were)\s+(?:₹|\$|rs)|\bunprofitable\b|\bin\s+the\s+red\b|\blos(?:t|es?|ing)\s+money\b/i;
const PROFIT = new RegExp(`\\b${DID}${FILLER}profits?\\b(?!\\s+(?:margins?|growth|fall|drop|decline|rise|warning|figures?))|(?<!\\b(?:more|less|most|least|as)\\s+)\\bprofitable\\b|\\bin\\s+the\\s+black\\b|\\bma(?:de?|kes?|king)\\s+money\\b`, 'i');
const NOTHING = /\b(?:earn(?:s|ed|ing)?|ma(?:de|kes?|king))\s+nothing\b|\bprofits?\b[^.,;]{0,40}\b(?:wiped\s+out|vanish(?:ed|es)|evaporat(?:ed|es)|disappear(?:ed|s))\b/i;
const NO_BAD_LOANS = /\b(?:no|zero|nil|without(?:\s+any)?|free\s+(?:of|from)(?:\s+any)?)\s+(?:gross\s+)?(?:bad\s+loans?|npas?|non-performing\s+(?:loans?|assets?))\b(?!\s+(?:figure|ratio|data))|\b(?:bad\s+loans?|npas?)\s+(?:was|were|is|are)\s+(?:nil|zero)\b/i;
const NO_DEBT = /\b(?:no|zero|nil|without(?:\s+any)?|free\s+(?:of|from)(?:\s+any)?)\s+(?:net\s+|long-term\s+|outstanding\s+)?(?:debts?|borrowings?|leverage|gearing)\b(?!\s*(?:to|\/)\s*equity|\s+(?:figure|ratio|data))|\bdebt[- ]free\b|\bow(?:es?|ed|ing)\s+(?:\w+\s+){0,3}nothing\b|\b(?:paid\s+off|cleared|repaid|wiped\s+out|eliminated|got\s+rid\s+of)\s+(?:all\s+)?(?:of\s+)?(?:its\s+|the\s+|their\s+)?(?:entire\s+)?(?:debts?|borrowings?)\b/i;
const EARNED = ['net_income', 'net_margin'], OWED = ['debt_to_equity', 'x:debt'];
const STATES: { pattern: RegExp; keys: string[]; holds(value: number): boolean }[] = [
  { pattern: LOSS, keys: EARNED, holds: (v) => v < 0 },
  { pattern: PROFIT, keys: EARNED, holds: (v) => v > 0 },
  { pattern: NOTHING, keys: EARNED, holds: (v) => v <= 0 },
  { pattern: NO_BAD_LOANS, keys: ['gross_npa'], holds: (v) => v === 0 },
  { pattern: NO_DEBT, keys: OWED, holds: (v) => v === 0 },
];
const DENIED = /\b(?:not|never|no|nor|neither|without|avoid(?:s|ed)?|fail(?:s|ed)?\s+to|unable\s+to|yet\s+to)\b|n['’]t\b/i;
/** "No debt" says no by itself, so there only what stands before it turns it round. */
const denied = (s: string, at: number, said: string) => DENIED.test(s.slice(Math.max(0, at - 20), at).split(/[,;]|\b(?:and|but|while|whereas)\b/i).at(-1)!) || (![NO_DEBT, NO_BAD_LOANS].some((p) => p.test(said)) && DENIED.test(said));

const newest = (facts: readonly Fact[]) => [...facts].sort((a, b) => (b.periodEnd ?? '').localeCompare(a.periodEnd ?? ''));
const SAME_BEFORE = /\b(?:the\s+same|equal|identical)\s+(?:\w+\s+)?$/i, SAME_AFTER = /^[^.;]{0,60}\b(?:was|were|is|are)\s+(?:exactly\s+)?(?:the\s+same|equal|identical)\b/i;
/** "A quarter of its sales" is a share, not three months. */
const QUARTERLY = /\bquarterly\b|\b(?:each|every|per|a|the)\s+quarter\b(?!\s+of\s+(?:its|the|all|sales|revenue|profit))/i;
/** Words that already say that a figure is below zero, or that something fell by it. */
const BELOW = new RegExp(`\\b(?:negative|minus|below\\s+zero|loss(?:es)?|los(?:t|es|ing)|down|lower|less|worse|contraction|${DOWN_WORDS})\\b`, 'i');
/** What the words around a measure say of its figure: that it is below zero, the same for two companies, or for three months. */
function readFigures(sentence: string, { facts, passageSentences }: StateSources): string[] {
  const problems: string[] = [], known = facts.filter((f) => f.value !== null && !f.derived), years = [...new Set(yearsIn(sentence))];
  if (QUARTERLY.test(sentence) && /\d/.test(sentence.replace(/\b(?:fy\s?'?)?(?:20)\d\d\b/gi, '')) && known.length && known.every((f) => f.periodType === 'ANNUAL') && !passageSentences.some((p) => /\bquarter/i.test(p))) problems.push('speaks of a quarter, but every cited figure is for a whole year');
  // "The net margin was 4%" of a margin of -4%.
  if (!BELOW.test(sentence)) for (const f of known) {
    if (f.value! >= 0 || f.unit !== 'percent') continue;
    const said = [...sentence.matchAll(/([-+−–]\s?)?(\d+(?:\.\d+)?)\s?(?:%|per\s?cent)/gi)].filter((n) => Math.abs(Number(n[2]) - Math.abs(f.value!)) < 0.0051);
    if (said.some((n) => !n[1]) && !known.some((o) => o !== f && o.value! > 0 && o.unit === 'percent' && Math.abs(o.value! + f.value!) < 0.0051)) problems.push(`leaves out that ${f.value}% is below zero`);
  }
  for (const t of findTerms(sentence)) {
    const mine = newest(known.filter((f) => f.metricKeys?.some((k) => t.keys.has(k)) && (years.length !== 1 || f.periodEnd?.startsWith(String(years[0])))));
    const sign = new RegExp(`\\b(negative|positive)\\s+(?:\\w+\\s+)?$`, 'i').exec(sentence.slice(0, t.start)) ?? /^[^.,;]{0,60}\b(?:was|were|is|are|turned|went|stayed|remained)\s+(?:not\s+)?(negative|positive)\b/i.exec(sentence.slice(t.end));
    if (sign && !/\bnot\b/i.test(sign[0]) && mine.length && mine.every((f) => Math.sign(f.value!) === (/negative/i.test(sign[1]) ? 1 : -1))) problems.push(`says that "${t.text}" was ${sign[1].toLowerCase()}, but the figure is not`);
    const each = [...new Map(newest(mine).reverse().map((f) => [f.company?.id, f.value!])).values()];
    if (each.length > 1 && (SAME_BEFORE.test(sentence.slice(0, t.start)) || SAME_AFTER.test(sentence.slice(t.end))) && Math.max(...each) - Math.min(...each) > 0.01 * Math.abs(Math.max(...each))) problems.push(`says that "${t.text}" was the same, but the cited figures differ`);
  }
  return problems;
}

export interface StateSources { facts: readonly Fact[]; allFacts: readonly Fact[]; /** Sentences of the cited passages. */ passageSentences: readonly string[]; companiesIn?: (text: string) => CompanySpot[] }
/** `rest` is the sentence without the words that were read here, for the check of all other words. */
export function readStates(sentence: string, src: StateSources): { problems: string[]; rest: string } {
  const problems = readFigures(sentence, src);
  let rest = sentence;
  for (const { pattern, keys, holds } of STATES) {
    const m = pattern.exec(sentence);
    if (!m) continue;
    const no = denied(sentence, m.index, m[0]);
    // A report may say it of a part of the company. Its own words are then compared as usual.
    if (src.passageSentences.some((p) => { const said = pattern.exec(p); return said !== null && denied(p, said.index, said[0]) === no; })) continue;
    const spots = src.companiesIn?.(sentence) ?? [];
    const who = (spots.filter((c) => c.start < m.index).at(-1) ?? spots[0])?.id, years = [...new Set(yearsIn(sentence))];
    const find = (facts: readonly Fact[]) => facts.filter((f) => f.value !== null && !f.derived && f.metricKeys?.some((k) => keys.includes(k)) && (!who || !f.company || f.company.id === who) && (years.length !== 1 || !f.periodEnd || Number(f.periodEnd.slice(0, 4)) === years[0])).sort((a, b) => (b.periodEnd ?? '').localeCompare(a.periodEnd ?? ''));
    // "From a profit to a loss" speaks of the year before.
    const back = /\bfrom\s+(?:an?\s+)?(?:net\s+)?$/i.test(sentence.slice(0, m.index)) || /\bfrom\s+/i.test(m[0]) ? 1 : 0;
    const known = find(src.facts)[back] ?? find(src.allFacts)[back];
    if (!known) problems.push(`says "${m[0]}", but no figure we looked up shows it`);
    else if (holds(known.value!) === no) problems.push(`says "${m[0]}", but the figure says the opposite`);
    else rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
  }
  return { problems, rest };
}
