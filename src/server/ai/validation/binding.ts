import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { comparedFigures } from './comparison.ts';
import type { Fact } from './factsheet.ts';
import type { ExtractedNumber } from './grounding.ts';
import { baseKey, findTerms, GROWTH_KEYS, shareKey, type Term } from './terms.ts';

/**
 * Is a correct number attached to the right measure, period and company, and does the wording agree
 * with its direction? The number check runs first; this looks only at numbers that matched something.
 * It reads grammar with rules, so it can object to a right sentence that is worded unusually. That costs
 * one repair. Blind spots are listed in docs/ai/evals.md.
 */
export interface BindingCandidate { n: ExtractedNumber; facts: Fact[]; /** Sentences or table rows that hold the number in a cited passage, and whose document it is. */ passageSentences: { text: string; companyIds?: ReadonlySet<string> }[] }
export type Company = NonNullable<Fact['company']>
export interface BindingProblem { n: ExtractedNumber; detail: string }

type Period =
  | { kind: 'fiscal'; year: number } | { kind: 'calendar'; year: number; month?: number } | { kind: 'quarter'; quarter: number | null; year?: number } | { kind: 'earlier' } | { kind: 'latest' };
interface Spot { start: number; end: number }
type PeriodSpot = Spot & { value: Period; text: string };
type CompanySpot = Spot & { id: string; text: string };
interface Clause extends Spot { comparison: boolean }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = `(${MONTHS.join('|')})[a-z]*\\.?`;
export const EARLIER = /\b(?:(?:a|one|the)\s+(?:year|quarter)\s+(?:earlier|before|ago)|(?:the\s+)?(?:previous|prior|preceding)\s+year|(?:the\s+)?year\s+before|previously|earlier)\b/gi;
const PERIODS: [RegExp, (m: RegExpExecArray) => Period][] = [
  [/\bq([1-4])\s*(?:of\s+)?(?:fy)?\s?'?(20\d\d|\d\d)?(?:[-–/]\d\d)?\b/gi, (m) => ({ kind: 'quarter', quarter: Number(m[1]), ...(m[2] ? { year: full(m[2]) } : {}) })],
  [/\b(?:the\s+)?(?:last|latest|previous|this|(?:june|september|december|march)|first|second|third|fourth)\s+quarter\b/gi, () => ({ kind: 'quarter', quarter: null })],
  [/\bfy\s?'?(20\d\d|\d\d)(?:\s?[-–/]\s?(20\d\d|\d\d))?(?!\d)/gi, (m) => ({ kind: 'fiscal', year: full(m[2] ?? m[1]) })],
  [new RegExp(`\\b(?:\\d{1,2}(?:st|nd|rd|th)?\\s+)?${MONTH}\\s+(?:\\d{1,2},?\\s+)?((?:19|20)\\d\\d)\\b`, 'gi'), (m) => ({ kind: 'calendar', year: Number(m[2]), month: MONTHS.indexOf(m[1].toLowerCase().slice(0, 3)) + 1 })],
  [/(?<![\d.,₹$])((?:19|20)\d\d)[-–/](\d\d)(?!\d|\.\d)/g, (m) => ({ kind: 'fiscal', year: full(m[2]) })],
  [/(?<![\d.,₹$-])((?:19|20)\d\d)(?!\d|[.,]\d|\s?(?:%|crore|lakh|cr\b|days))/g, (m) => ({ kind: 'calendar', year: Number(m[1]) })],
  [EARLIER, () => ({ kind: 'earlier' })],
  [/\b(?:latest|most\s+recent)\s+(?:financial\s+|fiscal\s+|reported\s+)?year\b/gi, () => ({ kind: 'latest' })],
];
const full = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
/** "Since FY23" and "from FY23 to FY26" describe a span, not when a figure was reported. */
const SPAN_BEFORE = /\b(?:since|before|after|until|till|between|over|beyond|by)\s+(?:the\s+)?$/i;
const SPAN_FROM_TO = /\bfrom\s+(?:fy\s?'?)?\d{2,4}\s+(?:to|through|until)\s+(?:fy\s?'?)?\d{2,4}(?![\d%.,]|\s?(?:%|crore|lakh|days|x\b))/gi;

function findPeriods(text: string): PeriodSpot[] {
  const spans = [...text.matchAll(SPAN_FROM_TO)].map((m) => [m.index, m.index + m[0].length]);
  const out: PeriodSpot[] = [];
  for (const [pattern, read] of PERIODS) for (const m of text.matchAll(pattern)) {
    const [start, end] = [m.index, m.index + m[0].length];
    if (out.some((o) => start < o.end && o.start < end) || spans.some(([a, b]) => start < b && a < end) || SPAN_BEFORE.test(text.slice(0, start))) continue;
    out.push({ start, end, text: m[0], value: read(m as RegExpExecArray) });
  }
  return out.sort((a, b) => a.start - b.start);
}

const SUFFIX = /\s+(?:ltd|limited|inc|corp|corporation|plc|co|company)\.?$/i;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** First words that start many company names and many ordinary sentences. */
const ORDINARY = /^(?:india|indian|bharat|general|global|national|united|international|american|first|bank|state|hindustan|standard|central|south|north|east|west|city|union|great|new|the|apex|prime|royal|star|sun|power|steel|energy|capital|asian|federal|associated|consolidated|universal|advanced|applied|modern|super)$/;
/** A symbol is used only when it is not also a finance word, such as "PAT". */
const symbolOf = (id: string) => { const alias = id.split(':').pop() ?? ''; return alias.length >= 3 && !findTerms(alias).length ? [{ id, alias, flags: 'gu' }] : []; };
/** Full name, name without "Ltd", symbol, and the first word when no other company here shares it. */
export function companyFinder(companies: Iterable<Company>): (text: string) => CompanySpot[] {
  const names = [...new Map([...companies].map((c) => [c.id, c.name.normalize('NFKC').replace(SUFFIX, '')]))].map(([id, name]) => ({ id, name }));
  const first = (name: string) => name.split(/\s+/)[0].toLowerCase();
  const aliases = names.flatMap(({ id, name }) => [
    { id, alias: name, flags: 'giu' }, ...symbolOf(id),
    ...(first(name).length >= 4 && !ORDINARY.test(first(name)) && names.filter((o) => first(o.name) === first(name)).length === 1 ? [{ id, alias: name.split(/\s+/)[0], flags: 'gu' }] : []),
    // "Dr. Reddy's" is what people call Dr. Reddy's Laboratories.
    ...(/^\p{L}{1,3}\.$/u.test(name.split(/\s+/)[0]) && name.split(/\s+/).length > 2 ? [{ id, alias: name.split(/\s+/).slice(0, 2).join(' '), flags: 'giu' }] : []),
  ]).sort((a, b) => b.alias.length - a.alias.length).map((a) => ({ id: a.id, pattern: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(a.alias).replace(/\\\./g, '\\.?').replace(/['’]/g, "['’]?")}(?![\\p{L}\\p{N}])`, a.flags) }));
  return (text) => {
    const out: CompanySpot[] = [];
    for (const { id, pattern } of aliases) for (const m of text.matchAll(pattern)) if (!out.some((o) => m.index < o.end && o.start < m.index + m[0].length)) out.push({ id, text: m[0], start: m.index, end: m.index + m[0].length });
    return out.sort((a, b) => a.start - b.start);
  };
}

const BREAK = /,(?=\s|$)|;|\s[-–—]\s|—|\b(?:and|while|whereas|but|although|though)\b|\b(?:against|versus|vs\.?|compared\s+(?:with|to))(?=\s)/gi;
const COMPARISON = /^(?:against|versus|vs|compared)/i;
function clausesOf(text: string, terms: readonly Term[]): Clause[] {
  const out: Clause[] = [];
  let start = 0;
  let comparison = false;
  for (const m of text.matchAll(BREAK)) {
    if (terms.some((t) => m.index >= t.start && m.index < t.end)) continue; // "cash vs profit", "cash and equivalents"
    out.push({ start, end: m.index, comparison });
    start = m.index + m[0].length;
    comparison = COMPARISON.test(m[0]) || /^\s*(?:(?:up|down)\s+)?(?:from|against|versus|vs|compared|than)\b/i.test(text.slice(start));
  }
  out.push({ start, end: text.length, comparison });
  return out;
}

const SENTENCE_END = /(?<!\b(?:rs|vs|ltd|no|inc|approx|co|st|dr|mr))[.!?](?=\s|$)|\n+/gi;
export function sentenceRanges(text: string): Spot[] {
  const out: Spot[] = [];
  let start = 0;
  for (const m of text.matchAll(SENTENCE_END)) { out.push({ start, end: m.index }); start = m.index + m[0].length; }
  if (start < text.length) out.push({ start, end: text.length });
  return out.filter((r) => text.slice(r.start, r.end).trim());
}

const isRow = (line: string) => /\||\t|\S {2,}\S/.test(line);
/** The table row, or the whole sentence even when the page broke it over several lines. */
export function passageUnit(text: string, at: number): string {
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = text.indexOf('\n', at) === -1 ? text.length : text.indexOf('\n', at);
  const line = text.slice(lineStart, lineEnd);
  if (isRow(line)) return line;
  const flat = text.replace(/\n(?!\s*\n)/g, ' ');
  const s = sentenceRanges(flat).find((r) => at >= r.start && at <= r.end);
  return s ? flat.slice(s.start, s.end) : line;
}

const UP = 'rose|ris(?:es?|en|ing)|grew|grown?|grows|growing|increas(?:e[ds]?|ing)|up(?!\\s+to\\b)|higher|climb(?:s|ed|ing)?|jump(?:s|ed|ing)?|surg(?:e[ds]?|ing)|gain(?:s|ed|ing)?|expand(?:s|ed|ing)?|widen(?:s|ed|ing)?|strengthen(?:s|ed|ing)?';
const DOWN = 'fell|fall(?:s|en|ing)?|declin(?:e[ds]?|ing)|decreas(?:e[ds]?|ing)|drop(?:s|ped|ping)?|down|lower|slip(?:s|ped|ping)?|shr(?:ank|unk|inks?|inking)|narrow(?:s|ed|ing)?|contract(?:s|ed|ing)|slow(?:s|ed|ing)|eas(?:e[ds]|ing)|dip(?:s|ped|ping)?|weaken(?:s|ed|ing)?|halved|reduced|cut';
const DIRECTION = new RegExp(`\\b(?:(${UP})|(${DOWN})|(improv(?:e[ds]?|ing))|(worsen(?:s|ed|ing)?|deteriorat(?:e[ds]?|ing)))\\b`, 'gi');
const NEGATED = /\b(?:not|never|no|without|n['’]t|nor|hardly|avoid\w*)\s+(?:\w+\s+){0,2}$/i;
type Direction = { sign: 1 | -1; word: string };
/** The last direction word in a stretch of text. "Improved" depends on whether higher is better for the metric. */
function directionIn(text: string, higherIsBetter: boolean | null): Direction | null {
  let found: Direction | null = null;
  for (const m of text.matchAll(DIRECTION)) {
    if (NEGATED.test(text.slice(0, m.index))) { found = null; continue; }
    if ((m[3] || m[4]) && higherIsBetter === null) continue;
    const sign = m[1] ? 1 : m[2] ? -1 : (m[3] ? 1 : -1) * (higherIsBetter ? 1 : -1);
    found = { sign: sign as 1 | -1, word: m[0] };
  }
  return found;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ymOf = (f: Fact) => { const m = /^(\d{4})-(\d{2})/.exec(f.periodEnd ?? ''); return m ? { y: Number(m[1]), m: Number(m[2]) } : null; };
const describePeriod = (f: Fact) => { const p = ymOf(f); return p ? `the ${f.periodType === 'QUARTER' ? 'quarter' : 'year'} to ${MONTH_NAMES[p.m - 1]} ${p.y}` : 'another period'; };

function periodConflict(p: Period, f: Fact, all: Iterable<Fact>): boolean {
  const end = ymOf(f);
  if (!end || !f.periodType) return false;
  const annual = f.periodType === 'ANNUAL';
  const india = f.company?.country !== 'US';
  const fiscalYear = annual ? [end.y, ...(!india && end.m <= 2 ? [end.y - 1] : [])] : india ? [end.m <= 3 ? end.y : end.y + 1] : [end.y, end.y + 1];
  switch (p.kind) {
    case 'fiscal': return !fiscalYear.includes(p.year) || !annual;
    case 'calendar': return p.year !== end.y || (p.month !== undefined && p.month !== end.m);
    case 'quarter': {
      if (annual) return true;
      // Indian years end in March: June is Q1. Elsewhere the quarter number depends on the company.
      const q = india ? { 6: 1, 9: 2, 12: 3, 3: 4 }[end.m] : undefined;
      return (p.year !== undefined && !fiscalYear.includes(p.year)) || (p.quarter !== null && q !== undefined && q !== p.quarter);
    }
    case 'latest': return [...all].some((o) => sameSeries(o, f) && (o.periodEnd ?? '') > (f.periodEnd ?? ''));
    case 'earlier': return false; // compared with the other figure in the sentence, below
  }
}
const keysOf = (f: Fact): ReadonlySet<string> => new Set(f.metricKeys ?? []);
const sameSeries = (a: Fact, b: Fact) => a.periodType === b.periodType && a.company?.id === b.company?.id && !a.derived && !b.derived && shareKey(keysOf(a), keysOf(b));

/** "Revenue grew 12% a year over three years" may use a three-year rate; "revenue grew 12%" may not. */
const YEARLY_HINT = /\b(?:cagr|(?:a|per|each)\s+year|annuali[sz]ed|(?:3|5|three|five)[- ]?(?:yr|year)s?)\b/i;
function metricConflict(term: Term, f: Fact, sentence: string): boolean {
  const keys = keysOf(f);
  if (!keys.size) return false;
  if (f.derived) return !shareKey(new Set([...term.keys].map(baseKey)), new Set([...keys].map(baseKey)));
  if (!shareKey(term.keys, keys)) return true;
  const multiYear = [...keys].some((k) => k.includes('cagr'));
  if (multiYear && !YEARLY_HINT.test(sentence)) return true;
  // "Profit was 9.8%" names an amount. It means the margin only if the sentence says what it is a share of.
  return keys.has('net_margin') && !/margin/i.test(term.text) && !/\b(?:revenue|sales|turnover|margin|each|every|per)\b/i.test(sentence);
}

const pureList = (gap: string) => /^[\s,]*(?:(?:and|&|or|both|the|its|in|for|at)\b[\s,]*)*$/i.test(gap);
/**
 * "ROCE and margin were 21% and 14%" and "21% and 18% in FY26 and FY25": lists of equal length are
 * matched in order. Returns nothing for ordinary sentences.
 */
function listPairs<T extends Spot>(spots: readonly T[], numbers: readonly ExtractedNumber[], text: string): Map<ExtractedNumber, T> {
  const stream = [...spots.map((s) => ({ s, n: null as ExtractedNumber | null, at: s.start })), ...numbers.map((n) => ({ s: null as T | null, n, at: n.index }))].sort((a, b) => a.at - b.at);
  const runs: { spots: T[]; numbers: ExtractedNumber[] }[] = [];
  for (const item of stream) {
    const last = runs.at(-1);
    const kind = item.s ? 'spots' : 'numbers';
    if (last && last[kind].length > 0) (last[kind] as unknown[]).push(item.s ?? item.n);
    else runs.push({ spots: item.s ? [item.s] : [], numbers: item.n ? [item.n] : [] });
  }
  const map = new Map<ExtractedNumber, T>();
  for (let i = 0; i + 1 < runs.length; i += 1) {
    const [a, b] = [runs[i], runs[i + 1]];
    const [list, values] = a.spots.length ? [a.spots, b.numbers] : [b.spots, a.numbers];
    if (list.length < 2 || list.length !== values.length || values.some((v) => map.has(v))) continue;
    const joined = list.slice(1).every((s, k) => pureList(text.slice(list[k].end, s.start))) && values.slice(1).every((v, k) => pureList(text.slice(values[k].end, v.index)));
    if (joined) values.forEach((v, k) => map.set(v, list[k]));
  }
  return map;
}

const AGAINST = /(?:\b(?:against|versus|vs\.?|compared\s+(?:with|to)|than|below|above|from))\s+(?:(?:about|around|nearly|the|its|a|an)\s+)*$/i;
const CHANGE_NOT = /\b(?:negative|positive|minus|plus)\s*$/i;

/** Every candidate must already match a cited fact or passage by value and unit. */
export function findBindingProblems(text: string, candidates: readonly BindingCandidate[], facts: readonly Fact[], companiesIn: (text: string) => CompanySpot[]): BindingProblem[] {
  const problems = new Map<ExtractedNumber, string>();
  let carried: Term | null = null; // for "It was 23.1% a year earlier."

  for (const range of sentenceRanges(text)) {
    const sentence = text.slice(range.start, range.end);
    const here = candidates.filter((c) => c.n.index >= range.start && c.n.index < range.end).map((c) => ({ ...c, n: { ...c.n, index: c.n.index - range.start, end: c.n.end - range.start }, original: c.n }));
    const terms = findTerms(sentence);
    if (!here.length) { carried = terms.at(-1) ?? null; continue; }
    const numbers = here.map((c) => c.n);
    const clauses = clausesOf(sentence, terms);
    const periods = findPeriods(sentence);
    const companies = companiesIn(sentence);
    const lists = { terms: listPairs(terms, numbers, sentence), periods: listPairs(periods, numbers, sentence), companies: listPairs(companies, numbers, sentence) };
    const compared = comparedFigures(sentence, numbers, companiesIn);
    let inherited: Term | null = /^\s*(?:it|this|that)\b/i.test(sentence) ? carried : null;
    const ok = new Map<ExtractedNumber, Fact[]>();
    const boundTo = new Map<ExtractedNumber, Term>();

    here.forEach((c, i) => {
      const { n } = c;
      const clause = clauses.find((k) => n.index >= k.start && n.index < k.end) ?? { start: 0, end: sentence.length, comparison: false };
      const nextStart = Math.min(clause.end, numbers[i + 1]?.index ?? Infinity);
      const inClause = terms.filter((t) => t.start >= clause.start && t.end <= clause.end);
      const adjacent = inClause.find((t) => t.start >= n.end && /^\s*(?:in\s+)?$/.test(sentence.slice(n.end, t.start)));
      const preceding = inClause.filter((t) => t.end <= n.index).at(-1);
      const following = inClause.find((t) => t.start >= n.end && t.start < nextStart);
      // Measures named since the last figure, as in "Profit, helped by lower tax, was ₹510 crore". Any of them may be the subject.
      const since = numbers[i - 1]?.end ?? 0;
      const named = [...terms.filter((t) => t.start >= since && t.end <= clause.start), ...(clause.comparison && inherited ? [inherited] : [])];
      const pool: Term | null = named.length ? { ...named[0], keys: new Set(named.flatMap((t) => [...t.keys])) } : inherited;
      const ahead = i === 0 && /^\s*(?:at|with)\b/i.test(sentence.slice(clause.start)) ? terms.find((t) => t.start >= clause.end) : undefined;
      const term = lists.terms.get(n) ?? adjacent ?? preceding ?? (clause.comparison ? pool ?? following : following ?? pool) ?? ahead ?? null;
      const direct = term !== null && inClause.includes(term);
      if (term) { boundTo.set(n, term); inherited = term; }

      const between = periods.filter((p) => p.start >= n.end && p.start < nextStart).at(0);
      const ownPeriod = lists.periods.get(n) ?? between ?? periods.filter((p) => p.start >= clause.start && p.end <= n.index && !numbers.some((o) => o !== n && o.index > p.end && o.index < n.index)).at(-1);
      const leading = !ownPeriod && !clause.comparison ? periods.find((p) => p.end <= (numbers[0]?.index ?? 0) && p.value.kind !== 'earlier') : undefined;
      const period = ownPeriod ?? leading;

      const after = companies.find((k) => k.start >= n.end && k.start < nextStart && /\b(?:at|for|by|of)\s+(?:the\s+)?$/i.test(sentence.slice(n.end, k.start)));
      const pair = compared && companies.find((k) => k.id === compared[i].of);
      const company = pair ?? lists.companies.get(n) ?? after ?? companies.filter((k) => k.end <= n.index).at(-1);

      const subject = term ? sentence.slice(Math.min(term.start, n.index), n.index) : sentence.slice(clause.start, n.index);
      const isChange = n.claimedSign !== 0 && !n.hasExplicitSign && !CHANGE_NOT.test(sentence.slice(0, n.index));
      const reasons: string[] = [];
      const good = c.facts.filter((f) => {
        const fail = (why: string) => { reasons.push(why); return false; };
        if (term && metricConflict(term, f, sentence)) return fail(`is ${f.label} in the source, but the sentence is about "${term.text}"`);
        if (period && periodConflict(period.value, f, facts)) return fail(`is for ${describePeriod(f)} in the source, but the sentence says "${period.text}"`);
        if (company && f.company && company.id !== f.company.id) return fail(`belongs to ${f.company.name}, but the sentence names "${company.text}"`);
        const growth = [...keysOf(f)].some((k) => GROWTH_KEYS.has(k));
        if (isChange && f.metricKeys?.length && !f.derived && !growth) return fail(`is the level of ${f.label}, but the sentence describes a change of that size`);
        if (growth && f.value && term && !/growth|cagr/i.test(term.text) && !/\b(?:to|from)\s*$/i.test(sentence.slice(0, n.index))) {
          const d = directionIn(subject, true);
          if (d && d.sign !== Math.sign(f.value)) return fail(`is ${f.value > 0 ? 'growth' : 'a decline'} in the source, but the sentence says "${d.word}"`);
        }
        return true;
      });
      ok.set(n, good);
      if (good.length) return;
      const terms_ = direct && term ? term : null;
      const quoted = c.passageSentences.filter(({ text: s, companyIds }) => {
        // A filing may give a figure about another company, but then its own sentence names that company.
        if (company && companyIds && !companyIds.has(company.id) && !companiesIn(s).some((k) => k.id === company.id)) { reasons.push(`comes from another company’s document, but the sentence names "${company.text}"`); return false; }
        if (terms_ && !findTerms(s).some((t) => shareKey(t.keys, terms_.keys))) { reasons.push(`does not appear with "${terms_.text}" in the cited passage`); return false; }
        const stated = findPeriods(s).flatMap((p) => (p.value.kind === 'fiscal' ? [p.value.year] : []));
        if (period?.value.kind === 'fiscal' && stated.length && !stated.includes(period.value.year)) { reasons.push(`is for another year in the cited passage, but the sentence says "${period.text}"`); return false; }
        return true;
      });
      if (!quoted.length) problems.set(c.original, reasons[0] ?? 'is not attached to what the source says');
    });

    // Two figures compared with each other: "fell from A to B", "B, up from A", "B, against A a year earlier".
    for (let i = 0; i + 1 < here.length; i += 1) {
      const [x, y] = [here[i], here[i + 1]];
      if (x.n.isPercent !== y.n.isPercent || x.n.currency !== y.n.currency || x.n.isPoints !== y.n.isPoints || x.n.isMultiple !== y.n.isMultiple) continue;
      const gap = sentence.slice(x.n.end, y.n.index);
      const fromTo = /\bfrom\s+(?:\w+\s+)?$/i.test(sentence.slice(0, x.n.index)) && /\bto\s+(?:\w+\s+)?$/i.test(gap);
      const reversed = !fromTo && AGAINST.test(gap);
      if (!fromTo && !reversed) continue;
      const [older, newer] = fromTo ? [x, y] : [y, x];
      const key = [...(boundTo.get(x.n)?.keys ?? [])];
      const better = key.length ? key.map((k) => METRIC_BY_KEY.get(k)?.higherIsBetter ?? null).reduce((a, b) => (a === b ? a : null)) : null;
      const clause = clauses.find((k) => x.n.index >= k.start && x.n.index < k.end);
      const before = sentence.slice(clause?.start ?? 0, x.n.index);
      const relation = /\b(?:below|less\s+than)\s*(?:\w+\s+)?$/i.test(gap) ? { sign: -1 as const, word: 'below' } : /\b(?:above|more\s+than)\s*(?:\w+\s+)?$/i.test(gap) ? { sign: 1 as const, word: 'above' } : null;
      const d = fromTo ? directionIn(before, better) : (relation ?? directionIn(gap, better) ?? directionIn(before, better));
      const delta = newer.n.value - older.n.value;
      if (d && Math.sign(delta) !== d.sign) { problems.set(y.original, `the sentence says "${d.word}", but the figures go from ${older.n.raw} to ${newer.n.raw}`); continue; }
      // "From" and "a year earlier" claim an order in time. "Against" and "below" on their own do not.
      const timed = fromTo || /\b(?:up|down)\s+from\s+(?:\w+\s+)?$/i.test(gap) || periods.some((p) => p.value.kind === 'earlier' && p.start >= y.n.end && p.start < (here[i + 2]?.n.index ?? Infinity));
      const pairs = (ok.get(older.n) ?? []).flatMap((a) => (ok.get(newer.n) ?? []).filter((b) => sameSeries(a, b) && a.id !== b.id).map((b) => [a, b] as const));
      if (timed && pairs.length && pairs.every(([a, b]) => (a.periodEnd ?? '') >= (b.periodEnd ?? ''))) problems.set(y.original, `the sentence puts ${older.n.raw} before ${newer.n.raw}, but in the source it came after`);
    }
    carried = inherited ?? terms.at(-1) ?? null;
  }
  return [...problems].map(([n, detail]) => ({ n, detail }));
}

export interface CitedSource { id: string; /** Undefined when we do not know whose it is, as for a calculation over several companies. */ companyIds?: ReadonlySet<string>; /** Empty for a fact. */ passage: string }
const PEERS = /\b(?:peers?|rivals?|competitors?|others?|another|both|each|either|(?:two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\s+(?:(?:private|public)(?:\s+sector)?\s+)?(?:companies|banks|lenders))\b/i;
/** Words that show the sentence is still about the company whose document it is. */
const OWN_VOICE = /\b(?:the\s+(?:company|bank|firm|group|filing|report|document)|it|its|management)\b/i;

/**
 * Whose sources support this statement? Works without any number in it. The statement is about the
 * companies it names, else those in its section title, else the one company the question was about.
 */
export function findCompanyProblems(text: string, title: string | undefined, sources: readonly CitedSource[], subject: string | null, companiesIn: (text: string) => CompanySpot[], nameOf: (id: string) => string): string[] {
  const inText = companiesIn(text);
  const inTitle = inText.length || !title ? [] : companiesIn(title);
  const named = new Map([...(inText.length ? inText : inTitle)].map((c) => [c.id, c.text]));
  const implied = !inText.length;
  // "A peer reports the same pressure" is openly about someone else.
  if (implied && PEERS.test(text)) return [];
  if (!named.size && subject) named.set(subject, nameOf(subject));
  if (!named.size) return [];
  const problems: string[] = [];
  const known = sources.filter((s) => s.companyIds !== undefined);
  const covers = (s: CitedSource, id: string) => s.companyIds!.has(id);
  const mentions = (s: CitedSource, id: string) => companiesIn(s.passage).some((c) => c.id === id);
  const ownVoice = OWN_VOICE.test(text) || known.some((s) => [...named.keys()].some((id) => covers(s, id)));

  if (known.length) for (const [id, name] of named) {
    if (known.some((s) => covers(s, id))) continue;
    // "The company supplies Sample Cables" may rest on a filing that says so. "Sample Cables grew" may not.
    if (inText.length && ownVoice && known.some((s) => mentions(s, id))) continue;
    problems.push(`${implied ? 'is about' : 'names'} "${name}", but no source from that company is cited`);
  }
  if (!problems.length && !PEERS.test(text)) for (const s of known) {
    // "ROCE of 21.4% is above Sample's 18.2%": the unnamed side is the company the question was about.
    if (subject && covers(s, subject)) continue;
    if ([...named.keys()].some((id) => covers(s, id) || (inText.length > 0 && mentions(s, id)))) continue;
    const owner = [...s.companyIds!][0];
    problems.push(owner ? `is about "${[...named.values()].join('", "')}", but cites ${s.id}, which belongs to ${nameOf(owner)}` : `is about "${[...named.values()].join('", "')}", but cites ${s.id}, an upload that is not tied to that company`);
  }
  // "Sample Cables' auditor resigned", citing Sample's ROCE and another company's auditor report.
  if (!problems.length) for (const r of sentenceRanges(text)) {
    const sentence = text.slice(r.start, r.end);
    if (/\d/.test(sentence) || findTerms(sentence).length || PEERS.test(sentence)) continue;
    const here = new Map(companiesIn(sentence).map((c) => [c.id, c.text]));
    const passages = known.filter((s) => s.passage);
    if (here.size && passages.length && !passages.some((s) => [...here.keys()].some((id) => covers(s, id) || mentions(s, id)))) problems.push(`says something about "${[...here.values()].join('", "')}" in words, but the passages cited belong to another company`);
  }
  return problems;
}
