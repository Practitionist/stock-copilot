import { ASSUMPTION_BY_KEY, assumptionsFor, SCENARIO_YEARS, type AssumptionKey, type Assumptions, type ScenarioModel } from '../../../contracts/scenario.ts';
import { extractNumbers, normaliseText } from '../validation/grounding.ts';
import type { Fact } from '../validation/factsheet.ts';

/**
 * Reads "what if Infosys margins fall to 18%?" without a model. Everything that was typed must fit. With more in it, the
 * question goes to the copilot, whose assumptions are then checked against the same words.
 */
type Topic = AssumptionKey | 'growth' | 'margin' | 'nim' | 'otherMargin';
export interface WhatIf { company: string | null; changes: { topic: Topic; /** The new level. */ to?: number; /** Points up or down from where it is now. */ by?: number }[]; years: number | null }
export type ReadWhatIf = { kind: 'whatIf'; value: WhatIf } | { kind: 'refused'; message: string } | null;

/** Longer names first: "operating margin" also holds "margin". */
const TOPICS: readonly [Topic, string][] = [
  ['revenueGrowth', String.raw`(?:revenue|sales|turnover|top[\s-]?line)\s+growth(?:\s+rate)?`], ['loanGrowth', String.raw`(?:loans?|lending|loan\s+book)\s+growth(?:\s+rate)?`], ['growth', String.raw`growth(?:\s+rate)?`],
  ['marginOnLoans', String.raw`(?:net\s+)?(?:interest\s+)?margins?\s+on\s+loans`], ['nim', String.raw`(?:net\s+interest\s+margins?|nims?)`], ['otherMargin', String.raw`(?:gross|net|net\s+profit)\s+margins?`],
  ['operatingMargin', String.raw`(?:operating|ebit)\s+(?:profit\s+)?margins?`], ['margin', String.raw`margins?`], ['taxRate', String.raw`(?:effective\s+)?tax(?:\s+rate)?`],
  ['capex', String.raw`(?:capex|capital\s+(?:spending|expenditure))`], ['workingCapital', String.raw`working\s+capital`], ['depreciation', 'depreciation'], ['otherIncome', String.raw`other\s+income`],
  ['creditCost', String.raw`credit\s+costs?`], ['costToIncome', String.raw`cost[\s-]to[\s-]income(?:\s+ratio)?`], ['feeIncome', String.raw`fees?(?:\s+income)?`],
];
const LEAD = /^(?:(?:and|so|ok(?:ay)?|now)[\s,]+)?(?:(?:show\s+(?:me\s+)?)?what\s+(?:if|happens\s+(?:if|when)|would\s+happen\s+if)|if|suppose|assume|imagine)\s+/i;
/** Only when a what-if is already on the board. */
const EDIT = /^(?:(?:please|now|and)\s+)*(?:set|make|use|change|try|put)\s+/i;
const TAIL = /[\s,]*(?:(?:then\s+)?what\s+(?:happens|would\s+happen)(?:\s+(?:then|to\s+(?:the\s+|its\s+)?(?:profits?|cash(?:\s+flow)?)))?|then|instead)?[\s?.!]*$/i;
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const YEARS = new RegExp(String.raw`[\s,]*(?:for|over)\s+(?:the\s+)?(?:next\s+)?(\d{1,2}|${Object.keys(WORDS).join('|')})\s*-?\s*(?:years?|yrs?)\b`, 'i');
const EACH_YEAR = /\s+(?:(?:a|per|each|every)\s+(?:year|annum)|annually|yearly|p\.?a\.?)(?=[\s,?.!]|$)/gi;
const DOWN = 'fall(?:s|en)?|fell|drop(?:s|ped)?|declines?|decreases?|slips?|slows?|shrinks?|narrows?|contracts?|lower|less|down';
const UP = 'rises?|rose|grows?|grew|increases?|climbs?|improves?|recovers?|widens?|expands?|higher|more|up';
const isDown = (w: string | undefined) => new RegExp(String.raw`\b(?:${DOWN})\b`, 'i').test(w ?? '');
const VERB = String.raw`(?:(?:is|are|was|were|goes?|stays?|moves?|comes?|gets?|${DOWN}|${UP})(?:\s+(?:down|up|back))?)`;
const NUMBER = String.raw`(-?\d+(?:\.\d+)?)\s*(%|per\s?cent\b|percentage\s+points?\b|points?\b|pp\b)?`;
const SUBJECT = String.raw`(?:(.+?)\s+)?`;
const LEVEL = TOPICS.map(([topic, words]) => [topic, new RegExp(String.raw`^${SUBJECT}(?:${words})\s+(${VERB}\s+)?(?:(to|at|of|by|=)\s+)?${NUMBER}(?:\s+of\s+(?:its\s+|average\s+)?(?:revenue|sales|income|loans))?(?:\s+(lower|higher|less|more))?$`, 'i')] as const);
const MOVES = new RegExp(String.raw`^${SUBJECT}(${DOWN}|${UP})\s+(?:(?:by|at)\s+)?(\d+(?:\.\d+)?)\s*(?:%|per\s?cent)$`, 'i');
const SALES = /^(?:(.+?)\s+)?(revenues?|sales|turnover|loans?|lending|loan\s+book)$/i;
const EMPTY_SUBJECT = /^(?:it|its|their|they|the|this|the\s+company|the\s+bank)$/i;

const company = (raw: string | undefined): string | null => { const s = (raw ?? '').replace(/^(?:the|its|their)\s+/i, '').replace(/\s+(?:its|their|the)$/i, '').replace(/['’]s?$/, '').trim(); return !s || EMPTY_SUBJECT.test(s) ? null : s; };
const refused = (message: string): ReadWhatIf => ({ kind: 'refused', message });

type Clause = { company: string | null; change: WhatIf['changes'][number] } | { refused: string } | null;
function readClause(text: string): Clause {
  for (const [topic, pattern] of LEVEL) {
    const m = pattern.exec(text);
    if (!m) continue;
    const [, subject, verb, link, digits, unit, side] = m;
    const n = Number(digits), points = /point|pp/i.test(unit ?? '');
    const moves = link === 'by' || Boolean(side) || (!link && new RegExp(String.raw`\b(?:${DOWN}|${UP})\b`, 'i').test(verb ?? ''));
    if (moves && !points) return { refused: `Do you mean ${digits} points, or down or up to a level? Say for example "margins fall by 3 points" or "margins fall to 18%".` };
    if (!moves && points) return null;
    return { company: company(subject), change: moves ? { topic, by: isDown(side ?? verb) ? -n : n } : { topic, to: n } };
  }
  // "Wipro grows 12%", "sales fall 5%".
  const m = MOVES.exec(text);
  if (!m) return null;
  const sales = SALES.exec(m[1] ?? '');
  const to = isDown(m[2]) ? -Number(m[3]) : Number(m[3]);
  if (sales) return { company: company(sales[1]), change: { topic: /^l/i.test(sales[2]) ? 'loanGrowth' : 'revenueGrowth', to } };
  // "Profits fall 5%" is a result, not something to assume.
  return /\b(?:profits?|earnings|income|cash|costs?|prices?|shares?|stock|debt|dividends?|rates?|inflation|rupee|dollar|demand)\b/i.test(m[1] ?? '') ? null : { company: company(m[1]), change: { topic: 'growth', to } };
}

export function readWhatIf(raw: string, { editing = false }: { editing?: boolean } = {}): ReadWhatIf {
  let text = normaliseText(raw).replace(/\s+/g, ' ').trim();
  const lead = LEAD.exec(text) ?? (editing ? EDIT.exec(text) : null);
  if (!lead || text.length > 200) return null;
  text = text.slice(lead[0].length).replace(TAIL, '');
  if (/\b(?:share|stock)\s+price\b/i.test(text)) return refused('A what-if here is about the business: sales, margins, tax and spending. We do not work out share prices.');
  text = text.replace(EACH_YEAR, '');
  const span = YEARS.exec(text);
  const years = span ? WORDS[span[1].toLowerCase()] ?? Number(span[1]) : null;
  if (span) text = `${text.slice(0, span.index)}${text.slice(span.index + span[0].length)}`.trim().replace(/^[\s,]+|[\s,]+$/g, '');
  const clauses = text.split(/\s*,\s*(?:and\s+|with\s+)?|\s+(?:and|with|but|while)\s+/i).filter(Boolean).map(readClause);
  if (!clauses.length || clauses.length > 6) return null;
  const changes: WhatIf['changes'] = [];
  let named: string | null = null;
  for (const c of clauses) {
    if (!c) return null;
    if ('refused' in c) return refused(c.refused);
    if (c.company && named && c.company.toLowerCase() !== named.toLowerCase()) return null;
    named ??= c.company;
    changes.push(c.change);
  }
  if (years !== null && (years < SCENARIO_YEARS.min || years > SCENARIO_YEARS.max)) return refused(`A what-if covers ${SCENARIO_YEARS.min} to ${SCENARIO_YEARS.max} years.`);
  return { kind: 'whatIf', value: { company: named, changes, years } };
}

/** Which assumption the words mean for this kind of company, or why there is none. */
export function keyFor(topic: Topic, model: ScenarioModel): { key: AssumptionKey } | { problem: string } {
  if (topic === 'growth') return { key: model === 'company' ? 'revenueGrowth' : 'loanGrowth' };
  if (topic === 'otherMargin') return { problem: 'Gross and net margin follow from the other assumptions. Change the operating margin instead.' };
  if (topic === 'nim' || topic === 'margin') {
    if (model === 'company') return topic === 'margin' ? { key: 'operatingMargin' } : { problem: 'Net interest margin is only used for lenders.' };
    return { problem: 'For a lender we use the margin on its loans, which is higher than the margin it reports. Say for example "margin on loans of 4.5%".' };
  }
  return { key: topic };
}

/** Measures whose figure may stand for an assumption, when the copilot cites one: "what if Wipro had Infosys's margin". */
const FROM_FACT: Partial<Record<AssumptionKey, readonly string[]>> = { revenueGrowth: ['revenue_growth_yoy', 'revenue_cagr_3y', 'revenue_cagr_5y'], operatingMargin: ['operating_margin'], creditCost: ['credit_cost'] };
const close = (a: number, b: number) => Math.abs(a - b) < 0.0051;

/** Sales that move by a percentage are growth, also without that word: "sales 10% badhe", "it grows 12%". */
const MOVING: readonly [Topic, RegExp][] = [['revenueGrowth', /\b(?:revenues?|sales|turnover|bikri)\b/i], ['loanGrowth', /\b(?:loans?|lending|loan\s+book)\b/i], ['growth', /\bgr(?:ows?|ew|own|owing)\b/i]];
function topicsIn(clause: string): Topic[] {
  const named = TOPICS.filter(([, words]) => new RegExp(String.raw`\b(?:${words})\b`, 'i').test(clause)).map(([t]) => t);
  return named.length ? named : MOVING.filter(([, p]) => p.test(clause)).map(([t]) => t);
}
/** "Less than 10%", "10% se kam", "between 10% and 18%": a limit names no level, so nothing may be assumed from it. */
const LIMIT_BEFORE = /\b(?:(?:less|more|lower|higher|fewer|greater)\s+than|at\s+(?:least|most)|under|over|above|below|up\s+to|within|beyond|kam\s+se\s+kam|(?:zyada|jyada)\s+se\s+(?:zyada|jyada))\s+$/i;
const LIMIT_AFTER = /^\s*(?:%|percent)?\s*(?:se\s+(?:kam|zyada|jyada|upar|neeche|niche)|or\s+(?:more|less|so)|ya\s+(?:zyada|kam)|tak\s+(?:hi|kabhi))\b/i;
const RANGE = /\bbetween\s+-?\d[\d.]*\s*%?\s*(?:and|to|-)\s*-?\d[\d.]*\s*%?|-?\d[\d.]*\s*%?\s*(?:aur|and|se|to|-)\s*-?\d[\d.]*\s*%?\s*ke\s+be?e?i?ch\b/gi;
const covers = (topic: Topic, key: AssumptionKey): boolean => topic === key || (['company', 'lender'] as const).some((m) => { const k = keyFor(topic, m); return 'key' in k && k.key === key; });

/** Hindi puts the verb after the number: "10% gir jaye". */
const FELL_AFTER = /^\s*(?:%|percent)?\s*(?:se\s+|ki\s+)?(?:kam|gir\w*|ghat\w*|neeche|niche|drops?|falls?|declines?|decreases?|lower|less)\b/i;
const ROSE_AFTER = /^\s*(?:%|percent)?\s*(?:se\s+|ki\s+)?(?:badh\w*|zyada|jyada|upar|rises?|increases?|higher|more)\b/i;
const partsOf = (question: string) => question.replace(RANGE, ' ').split(/[;?!]|,(?!\d)|\.(?!\d)|\s+(?:and|with|but|while|then|aur|lekin|magar|toh)\s+/i);
/**
 * Where each number the model wrote comes from: the reader's question, a fact it cites, or what was on the board before.
 * Anything else is an assumption we would be making ourselves, so it is refused.
 */
export function whatIfProblem({ assumptions, years }: { assumptions: Assumptions; years?: number }, from: { question: string; facts: readonly Fact[]; kept: { assumptions: Assumptions; years: number } | null }): string | null {
  const question = normaliseText(from.question);
  const entries = (Object.entries(assumptions) as [AssumptionKey, number | undefined][]).filter((e): e is [AssumptionKey, number] => e[1] !== undefined);
  if (!entries.length) return 'A scenario needs at least one assumption that the reader named.';
  // A part without a thing of its own goes on about the one before: "growth is 10% and 18%".
  let last: Topic[] = [];
  const clauses = partsOf(question).map((text) => { const own = topicsIn(text); last = own.length ? own : last; return { text, topics: last }; });
  for (const [key, value] of entries) {
    if (from.kept?.assumptions[key] === value) continue;
    const typed = clauses.some(({ text: clause, topics }) => {
      return (topics.length === 0 || topics.some((t) => covers(t, key))) && extractNumbers(clause).some((n) => {
        const next = clause.slice(n.end);
        if (LIMIT_BEFORE.test(clause.slice(0, n.index)) || LIMIT_AFTER.test(next)) return false;
        const falls = n.value < 0 || (key.endsWith('Growth') && (new RegExp(String.raw`\b(?:${DOWN})\s+(?:by\s+)?$`, 'i').test(clause.slice(0, n.index)) || FELL_AFTER.test(next)));
        // "3% kam" and "3% lower" say how far a margin moves, not where it ends.
        if (!key.endsWith('Growth') && (FELL_AFTER.test(next) || ROSE_AFTER.test(next))) return false;
        return (n.context === 'value' || n.isPercent) && n.currency === null && n.multiplier === 1 && !n.isPoints && !n.isMultiple && close(Math.abs(n.value), Math.abs(value)) && (value < 0) === falls;
      });
    });
    const cited = from.facts.some((f) => f.unit === 'percent' && f.value !== null && close(f.value, value) && (f.derived || (FROM_FACT[key] ?? []).some((m) => f.metricKeys?.includes(m))));
    if (!typed && !cited) return `${ASSUMPTION_BY_KEY.get(key)!.label} of ${value}% is not in the reader's question or in a fact you cite. Use only the reader's numbers.`;
  }
  if (years !== undefined && years !== from.kept?.years && !new RegExp(String.raw`\b(?:${years}|${Object.keys(WORDS).find((w) => WORDS[w] === years)})\s*-?\s*(?:years?|yrs?)\b`, 'i').test(question)) return `The reader did not ask for ${years} years. Leave "years" out.`;
  return null;
}

const SUPPOSES = /\b(?:what\s+(?:if|happens|would\s+happen)|suppos(?:e|ing)|assum(?:e|ing)|imagine|agar|ma+n\s*l\w+)\b|^\s*if\b|\bif\b(?=.*\d\s*(?:%|per\s?cent))/i;
export const asksWhatIf = (question: string): boolean => SUPPOSES.test(question);
const MOVES_AT_ALL = new RegExp(String.raw`\b(?:${DOWN}|${UP}|gir\w*|ghat\w*|kam|badh\w*|zyada|jyada|upar|neeche|niche)\b`, 'i');
const RESULT = /\b(?:what|how|which|kya|kitn\w*|kais\w*)\b/i, HOW_MUCH = /\b(?:how\s+much|kitn\w*)\b/i;
/** The one thing a part speaks of. "Net margin" is not also "margin", and "revenue grows" is not also "it grows". */
function topicOf(part: string): Topic | null {
  let rest = part;
  const named = TOPICS.flatMap(([topic, words]) => { const p = new RegExp(String.raw`\b(?:${words})\b`, 'gi'); if (!p.test(rest)) return []; rest = rest.replace(p, ' '); return [topic]; });
  return named.length > 1 ? null : named[0] ?? MOVING.find(([, p]) => p.test(part))?.[0] ?? null;
}
/**
 * Every assumption of a what-if, read from the question alone. Null as soon as one is missing, unclear or not among those
 * we work with: a what-if with half of what was asked would look like an answer.
 */
export function assumedIn(question: string, model: ScenarioModel): Assumptions | null {
  const text = normaliseText(question), found: Assumptions = {};
  if (/\b(?:years?|yrs?|saa?l|quarters?|months?|mahin\w*)\b/i.test(text.replace(EACH_YEAR, ''))) return null;
  for (const part of partsOf(text).flatMap((p) => p.split(/\b(?:if|when|agar)\b/i))) {
    const numbers = extractNumbers(part), topic = topicOf(part);
    if (!numbers.length) {
      const moves = MOVES_AT_ALL.test(part);
      if (RESULT.test(part) ? !(topic && moves) || HOW_MUCH.test(part) : !topic && !moves) continue;
      return null;
    }
    const known = topic && keyFor(topic, model), key = known && 'key' in known ? known.key : null, range = key && assumptionsFor(model).find((d) => d.key === key);
    if (numbers.length > 1 || !key || !range || found[key] !== undefined) return null;
    const value = [numbers[0].value, -numbers[0].value].find((v) => v >= range.min && v <= range.max && !whatIfProblem({ assumptions: { [key]: v } }, { question: part, facts: [], kept: null }));
    if (value === undefined) return null;
    found[key] = value;
  }
  return Object.keys(found).length ? found : null;
}
