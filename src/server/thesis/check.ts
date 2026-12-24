import type { ClaimStatus, ThesisStatusValue } from '../../contracts/thesis.ts';
import { METRIC_BY_KEY, type MetricUnit } from '../../contracts/metrics.ts';
import type { MetricPoint } from '../../contracts/company.ts';
import { currencyName } from '../../lib/format.ts';
import { displayValue, periodLabel, type Currency } from '../ai/evidence/format.ts';

/**
 * Deterministic thesis checks. No model is involved.
 *
 * HOLDS      the latest value meets the condition.
 * BROKEN     it does not.
 * WEAKENING  it meets the condition, but either
 *            (a) it is within the margin of the threshold: 5% of the threshold, and at least the floor
 *                for its unit below (0.5 points for percentages), or
 *            (b) it moved toward the threshold in each of the last three periods (four values needed).
 * NO_DATA    the latest period has no usable value. An older value is never passed off as current.
 */
export const MARGIN_SHARE = 0.05;
export const MARGIN_FLOOR: Record<MetricUnit, number> = { percent: 0.5, ratio: 0.05, score: 0.1, days: 1, currency: 0, count: 0 };
export const TREND_PERIODS = 3;

export type Operator = 'GTE' | 'LTE' | 'GT' | 'LT';
export interface CheckResult { result: Exclude<ClaimStatus, 'UNCHECKED'>; observed: number | null; explanation: string; point: MetricPoint | null }

const meets = (v: number, op: Operator, t: number) => (op === 'GTE' ? v >= t : op === 'LTE' ? v <= t : op === 'GT' ? v > t : v < t);
export const operatorWords: Record<Operator, string> = { GTE: 'at least', LTE: 'at most', GT: 'above', LT: 'below' };

/** The currency a sentence names, or null when it names none or both. Lakh and crore are rupees. */
export function currencyInText(text: string): Currency | null {
  const inr = /₹|\brs\b|\binr\b|\brupees?\b|(?:\b|\d)(?:lakhs?|lacs?|crores?|cr)\b/i.test(text), usd = /\$|\busd\b|\bdollars?\b/i.test(text);
  return inr === usd ? null : inr ? 'INR' : 'USD';
}

/**
 * Limits on amounts are in the currency the company reports in, which the editor shows. `text` is the person's
 * sentence: when it names another currency, the two are not compared.
 */
export function evaluateMetricClaim(claim: { metricKey: string; operator: Operator; threshold: number; text?: string }, points: readonly MetricPoint[]): CheckResult {
  const metric = METRIC_BY_KEY.get(claim.metricKey);
  const series = points.filter((p) => p.key === claim.metricKey).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
  const latest = series[0];
  if (!metric || !latest) return { result: 'NO_DATA', observed: null, explanation: `${metric?.label ?? 'This metric'} is not available for this company yet.`, point: null };
  const currency = latest.currency === 'INR' || latest.currency === 'USD' ? latest.currency : undefined;
  const show = (v: number) => displayValue(v, metric.unit === 'days' || metric.unit === 'count' ? 'count' : metric.unit, currency);
  const period = periodLabel(latest.periodType, latest.periodEnd);
  if (latest.status !== 'OK' || latest.value === null) {
    return { result: 'NO_DATA', observed: null, explanation: `${metric.label} is not available for the ${period}${latest.reason ? `: ${latest.reason.replace(/\.$/, '').toLowerCase()}` : ''}.`, point: latest };
  }
  const { operator, threshold } = claim;
  if (metric.unit === 'currency') {
    if (!currency) return { result: 'NO_DATA', observed: null, explanation: `${metric.label} for the ${period} is in a currency we cannot compare with your limit.`, point: latest };
    const written = claim.text ? currencyInText(claim.text) : null;
    if (written && written !== currency) return { result: 'NO_DATA', observed: null, explanation: `Your limit is in ${currencyName(written)}, but the company reports in ${currencyName(currency)}. Edit this reason to set a limit in ${currencyName(currency)}.`, point: latest };
  }
  const base = `${metric.label} was ${show(latest.value)} in the ${period}. You expected ${operatorWords[operator]} ${show(threshold)}.`;
  const done = (result: CheckResult['result'], extra = ''): CheckResult => ({ result, observed: latest.value, explanation: extra ? `${base} ${extra}` : base, point: latest });
  if (!meets(latest.value, operator, threshold)) return done('BROKEN');

  const margin = Math.max(MARGIN_SHARE * Math.abs(threshold), MARGIN_FLOOR[metric.unit]);
  if (Math.abs(latest.value - threshold) <= margin) return done('WEAKENING', 'It still meets your condition, but only just.');

  const recent = series.slice(0, TREND_PERIODS + 1);
  const falling = operator === 'GTE' || operator === 'GT';
  const toward = recent.length === TREND_PERIODS + 1 && recent.every((p) => p.status === 'OK' && p.value !== null && p.currency === latest.currency)
    && recent.slice(0, -1).every((p, i) => (falling ? p.value! < recent[i + 1].value! : p.value! > recent[i + 1].value!));
  return toward ? done('WEAKENING', 'It still meets your condition, but it has moved toward your limit for three periods in a row.') : done('HOLDS');
}

/** A gap in the data never clears or softens an earlier result. */
export const nextClaimStatus = (current: ClaimStatus, result: ClaimStatus): ClaimStatus => (result === 'NO_DATA' && current !== 'UNCHECKED' ? current : result);

/** Any broken reason breaks the thesis; any weakening one puts it on watch. Reasons we could not check are shown but do not count. */
export function rollUp(claims: readonly ClaimStatus[]): Exclude<ThesisStatusValue, 'ARCHIVED'> {
  if (claims.includes('BROKEN')) return 'BROKEN';
  if (claims.includes('WEAKENING')) return 'WATCH';
  return claims.includes('HOLDS') ? 'INTACT' : 'DRAFT';
}
