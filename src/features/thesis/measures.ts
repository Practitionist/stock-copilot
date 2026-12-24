import type { CompanyView, MetricPoint } from '../../contracts/company.ts';
import { METRIC_BY_KEY, type MetricGroup, type MetricUnit } from '../../contracts/metrics.ts';
import type { ThesisInput } from '../../contracts/thesis.ts';
import { currencyName, formatByUnit, formatNumber, type CurrencyCode } from '../../lib/format.ts';
import { parseTyped } from '../../lib/typed-number.ts';
import { currencyInText, evaluateMetricClaim, type CheckResult, type Operator } from '../../server/thesis/check.ts';

/** One measure a reason can use, with its recent readings, newest first of each kind. */
export interface Measure { key: string; label: string; plain: string; unit: MetricUnit; group: MetricGroup; points: MetricPoint[] }
export type PeriodType = 'ANNUAL' | 'QUARTER';
/** Eight periods to draw, and the three before them that the check needs to see a trend in the oldest one. */
const READINGS = 11;

export const toMeasures = (company: Pick<CompanyView, 'metrics'>): Measure[] => company.metrics.map(({ definition: d, history }) => ({
  key: d.key, label: d.label, plain: d.plain, unit: d.unit, group: d.group,
  // The source is said once, with the newest reading, so a page with every measure stays small.
  points: (['ANNUAL', 'QUARTER'] as const).flatMap((t) => history.filter((p) => p.periodType === t).slice(0, READINGS).map((p, i) => (i === 0 ? p : { ...p, provenance: null }))),
}));
/** Runs the same rule the server uses, so the preview and the saved check always agree. */
export const preview = (m: Measure, periodType: PeriodType, operator: Operator, threshold: number, text?: string): CheckResult =>
  evaluateMetricClaim({ metricKey: m.key, operator, threshold, text }, m.points.filter((p) => p.periodType === periodType));
export const latestOf = (m: Measure, periodType: PeriodType): MetricPoint | null => m.points.find((p) => p.periodType === periodType) ?? null;

/** The currency a limit on this measure is in: the one the company reports in. `fallback` is the share's, for when we hold no amount yet. */
export function limitCurrency(m: Measure | undefined, periodType: PeriodType, fallback: CurrencyCode): CurrencyCode {
  const code = m && (latestOf(m, periodType)?.currency ?? m.points.find((p) => p.currency)?.currency);
  return code === 'INR' || code === 'USD' ? code : fallback;
}
const otherCurrency = (m: Measure, text: string, currency: CurrencyCode) => { const written = m.unit === 'currency' ? currencyInText(text) : null; return written && written !== currency ? written : null; };

/** People think of large amounts in crore or million, so that is what they type. Storage keeps full units. */
export function thresholdUnit(unit: MetricUnit, currency: CurrencyCode): { suffix: string; scale: number } {
  switch (unit) {
    case 'percent': return { suffix: '%', scale: 1 };
    case 'ratio': return { suffix: 'times', scale: 1 };
    case 'days': return { suffix: 'days', scale: 1 };
    case 'currency': return currency === 'INR' ? { suffix: '₹ crore', scale: 1e7 } : { suffix: '$ million', scale: 1e6 };
    default: return { suffix: '', scale: 1 };
  }
}
export const OPERATOR_WORDS: Record<Operator, string> = { GTE: 'at or above', LTE: 'at or below', GT: 'above', LT: 'below' };

export interface DraftClaim { key: string; kind: 'METRIC' | 'TEXT'; text: string; /** True once the person wrote the sentence themselves. */ ownText: boolean; /** They saw that their sentence and their limit differ, and want both as they are. */ keepText: boolean; metricKey: string; operator: Operator; /** As typed, in the unit shown beside the field. */ threshold: string; periodType: PeriodType }
let counter = 0;
export const newClaim = (over: Partial<DraftClaim> = {}): DraftClaim => ({ key: `c${counter++}`, kind: 'TEXT', text: '', ownText: false, keepText: false, metricKey: '', operator: 'GTE', threshold: '', periodType: 'ANNUAL', ...over });

export const parseThreshold = parseTyped;
/** Avoids 0.1 + 0.2 style tails when an amount is scaled. */
const scaled = (value: number, by: number) => Number((value * by).toPrecision(15));

export function sentenceFor(c: Pick<DraftClaim, 'operator' | 'threshold' | 'periodType'>, m: Measure, fallback: CurrencyCode): string {
  const value = c.threshold.trim();
  if (!value) return '';
  const { suffix } = thresholdUnit(m.unit, limitCurrency(m, c.periodType, fallback));
  const amount = suffix === '%' ? `${value}%` : suffix.startsWith('₹') || suffix.startsWith('$') ? `${suffix[0]}${value}${suffix.slice(1)}` : [value, suffix].filter(Boolean).join(' ');
  return `${m.label} stays ${OPERATOR_WORDS[c.operator]} ${amount}${c.periodType === 'QUARTER' ? ' each quarter' : ''}`;
}

const LOW_WORDS = /\b(?:low|lower|less|little|small|under|below|at most|no more|debt[- ]?free|falls?|falling|shrinks?|kam)\b/i;
const HIGH_WORDS = /\b(?:high|higher|more|much|many|above|over|at least|strong|good|grow\w*|rising|zyada)\b/i;
const NOT_WORD = /\b(?:not|never|no|without|avoid\w*|[a-z]+n['’]t|nahi)\b/i;
/** "Low-cost deposits" and "high-margin products" name a kind of thing. They do not say which way the figure should go. */
const KIND = /\b(?:low|high)(?:er)?-(?!than\b)[a-z]+|\blow(?:er)? cost (?=deposits?\b|funds?\b|funding\b)/gi;
/** Which way the person's words point: "not too much loan" means low, "never falls below" means high. Null when they say neither. */
export function directionIn(sentence: string): 'GTE' | 'LTE' | null {
  const words = sentence.replace(KIND, ' ');
  const low = LOW_WORDS.exec(words), high = HIGH_WORDS.exec(words);
  const word = low && (!high || low.index <= high.index) ? low : high;
  if (!word) return null;
  const says = word === low ? 'LTE' : 'GTE';
  // "No more than" and "at least" carry their own meaning; other negations turn the word round.
  return NOT_WORD.test(words.slice(0, word.index)) && !/^no more$/i.test(word[0]) ? (says === 'LTE' ? 'GTE' : 'LTE') : says;
}
/** The direction to start from: what the person wrote, then what is usually better for this measure. */
export function startOperator(metricKey: string, words = ''): Operator {
  return directionIn(words) ?? (METRIC_BY_KEY.get(metricKey)?.higherIsBetter === false ? 'LTE' : 'GTE');
}

const AMOUNT_IN = (op: Operator, amount: string) => ({ GTE: `${amount} or more`, LTE: `${amount} or less`, GT: `above ${amount}`, LT: `below ${amount}` })[op];
/** What a limit means, in one sentence, with where the figure stands now. Null until there is a limit. */
export function meaning(c: DraftClaim, m: Measure, currency: CurrencyCode): string | null {
  const typed = parseThreshold(c.threshold);
  if (typed === null) return null;
  const { scale } = thresholdUnit(m.unit, currency);
  const show = (v: number) => (m.unit === 'ratio' ? formatNumber(v, 2, currency) : formatByUnit(v, m.unit, currency));
  const result = preview(m, c.periodType, c.operator, scaled(typed, scale), c.ownText ? c.text : undefined);
  const name = /^[A-Z][a-z]/.test(m.label) && !/^(?:Beneish|Piotroski|Altman)\b/.test(m.label) ? m.label[0].toLowerCase() + m.label.slice(1) : m.label;
  const now = result.observed === null ? 'We have no current figure to check it against.' : `Now: ${show(result.observed)}, ${result.result === 'BROKEN' ? 'so it does not hold' : result.result === 'WEAKENING' ? 'so it holds, but it is close or getting closer' : 'so it holds'}.`;
  return `This holds while ${name} is ${AMOUNT_IN(c.operator, m.unit === 'percent' ? `${formatNumber(typed, 2, currency)}%` : show(scaled(typed, scale)))}. ${now}`;
}

/** A sentence this form wrote, now or in an older version: "ROCE stays at or above 15%". */
const isGenerated = (text: string, m: Measure): boolean => text.startsWith(`${m.label} stays `) && /^(?:at or above|at or below|above|below) [₹$]?-?[\d,.]+(?:%| times| days| crore| million)?(?: each quarter)?$/.test(text.slice(m.label.length + 7));
/** Says how the person's own sentence disagrees with the limit beside it. Null when it does not, or when they chose to keep both. */
export function conflictIn(c: DraftClaim, m: Measure | undefined): string | null {
  const typed = parseThreshold(c.threshold);
  if (c.kind !== 'METRIC' || !m || !c.ownText || c.keepText || typed === null || !c.text.trim()) return null;
  // Years and spans of time are not limits.
  const numbers = [...c.text.replace(/\b(?:19|20)\d\d\b|\bfy\s?\d+|\b\d+[- ]?(?:years?|yrs?|quarters?|months?)\b/gi, ' ').matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((n) => Number(n[0].replace(/,/g, '')));
  if (numbers.length > 0 && !numbers.includes(Math.abs(typed))) return `Your sentence says ${numbers[0].toLocaleString('en-IN')}, but your limit is ${c.threshold.trim()}.`;
  const says = directionIn(c.text);
  const wants = c.operator === 'GTE' || c.operator === 'GT' ? 'GTE' : 'LTE';
  return says && says !== wants ? `Your sentence reads as if ${says === 'GTE' ? 'higher' : 'lower'} is better, but the limit is set to stay ${OPERATOR_WORDS[c.operator]} ${c.threshold.trim()}.` : null;
}

type Claim = ThesisInput['claims'][number];
export function toDraft(c: Claim, measures: readonly Measure[], fallback: CurrencyCode): DraftClaim {
  if (c.kind === 'TEXT') return newClaim({ text: c.text, ownText: true });
  const m = measures.find((x) => x.key === c.metricKey);
  const currency = limitCurrency(m, c.periodType, fallback);
  // An amount in another currency cannot be relabelled, so the person sets the limit again.
  const threshold = m && otherCurrency(m, c.text, currency) ? '' : String(scaled(c.threshold, 1 / thresholdUnit(m?.unit ?? 'score', currency).scale));
  return newClaim({ kind: 'METRIC', text: c.text, ownText: !(m && isGenerated(c.text, m)), metricKey: c.metricKey, operator: c.operator, threshold, periodType: c.periodType });
}
/** Returns the claim to send, or what is wrong with it in words the form can show. */
export function toClaim(c: DraftClaim, measures: readonly Measure[], fallback: CurrencyCode): { claim: Claim } | { error: string } {
  if (c.ownText && c.text.trim().length > 300) return { error: 'This reason is too long. Shorten it to 300 characters.' };
  if (c.kind === 'TEXT') return c.text.trim().length >= 3 ? { claim: { kind: 'TEXT', text: c.text.trim() } } : { error: 'Write the reason, or remove it.' };
  const m = measures.find((x) => x.key === c.metricKey);
  if (!m) return { error: 'Choose what to measure.' };
  const typed = parseThreshold(c.threshold);
  if (typed === null) return { error: 'Enter your limit as a number.' };
  const currency = limitCurrency(m, c.periodType, fallback);
  const text = (c.ownText && c.text.trim()) || sentenceFor(c, m, fallback);
  const written = otherCurrency(m, text, currency);
  if (written) return { error: `Your sentence is in ${currencyName(written)}, but the company reports in ${currencyName(currency)}. Set the limit and the sentence in ${currencyName(currency)}.` };
  const conflict = conflictIn(c, m);
  if (conflict) return { error: `${conflict} Change one of them, or keep both.` };
  return { claim: { kind: 'METRIC', text, metricKey: m.key, operator: c.operator, threshold: scaled(typed, thresholdUnit(m.unit, currency).scale), periodType: c.periodType } };
}

/** Measures offered as one-tap starting points: those with a figure, most telling first. */
const STARTERS = ['roce', 'operating_margin', 'revenue_growth_yoy', 'debt_to_equity', 'ocf_to_net_income', 'receivable_days', 'nim', 'gross_npa', 'capital_adequacy', 'roe', 'net_margin', 'promoter_pledge'];
export const starterMeasures = (measures: readonly Measure[], max = 5): Measure[] => STARTERS.flatMap((k) => measures.find((m) => m.key === k && latestOf(m, 'ANNUAL')?.value != null) ?? []).slice(0, max);
export const claimFromMeasure = (m: Measure): DraftClaim => newClaim({ kind: 'METRIC', metricKey: m.key, operator: startOperator(m.key) });
