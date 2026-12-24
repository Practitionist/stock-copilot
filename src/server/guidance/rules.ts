import type { MetricPoint } from '../../contracts/company.ts';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { displayValue, longDate, type Currency } from '../ai/evidence/format.ts';

/** Sentences worth sending to a model: they talk about the future and about something checkable. */
const FUTURE = /\b(?:expect(?:s|ed|ing)?|target(?:s|ed|ing)?|guid(?:e|ance|ing)|aim(?:s|ing)?|plan(?:s|ned|ning)?|intend(?:s|ed)?|on\s+track|aspir\w+|outlook|will\s+(?:be|reach|achieve|complete|commission|invest|launch|reduce|double)|by\s+(?:fy|the\s+end|q[1-4]|20\d\d|march|december)|over\s+the\s+next)\b/i;
export const mayHoldGuidance = (text: string) => FUTURE.test(text);

/**
 * The last day of the period a promise is about, worked out by code. Indian fiscal years end on
 * 31 March. For other countries "FY27" depends on the company, so it stays unknown.
 */
export function dueDateFor(period: string | null, country: 'IN' | 'US'): Date | null {
  if (!period) return null;
  const p = period.toLowerCase().replace(/\s+/g, ' ');
  const end = (y: number, month: number) => new Date(Date.UTC(y, month, 0)); // month is 1-based; day 0 is its last day
  const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
  const ordinals: Record<string, string> = { first: '1', second: '2', third: '3', fourth: '4', '1st': '1', '2nd': '2', '3rd': '3', '4th': '4' };
  const spoken = p.replace(/\b(first|second|third|fourth|1st|2nd|3rd|4th)\s+quarter\b/g, (_, w: string) => `q${ordinals[w]}`);
  const quarter = /\bq([1-4])\s*(?:of\s*)?(?:the\s+)?(?:fy|fiscal(?:\s+year)?|financial\s+year)?\s*'?(20\d\d|\d\d)\b/.exec(spoken);
  // Without a known year end, "Q2 2026" has no date we can work out.
  if (quarter && country !== 'IN') return null;
  if (quarter) { const q = Number(quarter[1]); const y = year(quarter[2]); return q === 4 ? end(y, 3) : end(y - 1, 3 + q * 3); }
  const range = /\bfy\s*'?(20\d\d|\d\d)\s*[-–/]\s*(\d\d|20\d\d)\b/.exec(p);
  if (range && country === 'IN') return end(year(range[2]), 3);
  const fiscal = /\b(?:fy|fiscal(?:\s+year)?|financial\s+year)\s*'?(20\d\d|\d\d)\b/.exec(p);
  if (fiscal) return country === 'IN' ? end(year(fiscal[1]), 3) : null;
  const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const month = new RegExp(`\\b(${months.map((m) => `${m}|${m.slice(0, 3)}`).join('|')})\\.?\\s*(?:\\d{1,2},?\\s*)?(20\\d\\d)\\b`).exec(p);
  if (month) return end(Number(month[2]), months.findIndex((m) => m.startsWith(month[1].slice(0, 3))) + 1);
  const calendar = /\b(?:cy|calendar(?:\s+year)?|end\s+of)\s*(20\d\d)\b/.exec(p);
  return calendar ? end(Number(calendar[1]), 12) : null;
}

export type PeriodSpan = 'ANNUAL' | 'QUARTER' | 'HALF_YEAR' | 'NINE_MONTHS' | 'UNCLEAR';
const SPANS: [PeriodSpan, RegExp][] = [
  ['NINE_MONTHS', /\b(?:nine|9)[- ]months?\b|\b9m\b/i],
  ['HALF_YEAR', /\bhalf[- ]?year(?:ly)?\b|\b(?:first|second|1st|2nd)\s+half\b|\b(?:six|6)[- ]months?\b|\bh[12]\b/i],
  ['QUARTER', /\bquarter(?:s|ly)?\b|\b(?:three|3)[- ]months?\b|\bq[1-4]\b|\b[1-4]q\b/i],
];
const YEARLY = /\b(?:fy|fiscal|financial\s+year|full[- ]year|years?|annual(?:ly)?|cy|calendar)(?:\b|(?=\s?'?\d))|\b20\d\d[-–/]\d\d\b/i;
/**
 * How long a period the statement is about. The words just before the date matter: "quarter ending
 * March 31, 2026" must never be compared with the full year that ends on the same day. Anything that
 * is not plainly one kind of period is UNCLEAR and is not checked.
 */
export function periodSpan(targetPeriod: string | null, quote: string): PeriodSpan {
  if (!targetPeriod) return 'UNCLEAR';
  const at = quote.toLowerCase().indexOf(targetPeriod.toLowerCase());
  const near = at === -1 ? targetPeriod : quote.slice(Math.max(0, at - 45), at + targetPeriod.length + 25);
  const named = SPANS.filter(([, p]) => p.test(near)).map(([k]) => k);
  if (named.length > 1) return 'UNCLEAR';
  // A shorter period named anywhere else in the sentence leaves doubt about which one the figure belongs to.
  if (!named.length) return SPANS.some(([, p]) => p.test(quote)) ? 'UNCLEAR' : YEARLY.test(near) ? 'ANNUAL' : 'UNCLEAR';
  return named[0];
}

export interface Commitment { metricKey: string | null; targetLow: number | null; targetHigh: number | null; dueDate: Date | null; span: PeriodSpan }
export type Resolution = { status: 'OPEN' | 'MET' | 'MISSED' | 'UNVERIFIABLE'; explanation: string; observed: number | null; periodEnd: string | null };
/** Results are filed weeks after a period ends. Until then a due promise is still open, not missed. */
const REPORTING_GRACE_DAYS = 120;

/** Compares a promise with the reported metric for the same period end. Never uses a nearby period instead. */
export function resolvePromise(p: Commitment, points: readonly MetricPoint[], today: Date, currency: Currency): Resolution {
  const out = (status: Resolution['status'], explanation: string, point?: MetricPoint): Resolution => ({ status, explanation, observed: point?.value ?? null, periodEnd: point?.periodEnd ?? null });
  const metric = p.metricKey ? METRIC_BY_KEY.get(p.metricKey) : undefined;
  if (!p.dueDate) return out('UNVERIFIABLE', 'The statement does not give a date we can check.');
  if (!metric || (p.targetLow === null && p.targetHigh === null)) return out('UNVERIFIABLE', 'The statement does not give a number we can check against reported figures.');
  if (p.span === 'HALF_YEAR' || p.span === 'NINE_MONTHS') return out('UNVERIFIABLE', `The statement is about ${p.span === 'HALF_YEAR' ? 'a half year' : 'nine months'}. We only hold figures for quarters and full years.`);
  if (p.span === 'UNCLEAR') return out('UNVERIFIABLE', 'The statement does not say clearly whether it means a quarter or a full year.');
  if (p.dueDate > today) return out('OPEN', `Due by ${longDate(p.dueDate.toISOString())}.`);
  const due = p.dueDate.toISOString().slice(0, 7);
  const point = points.find((x) => x.key === metric.key && x.periodType === p.span && x.status === 'OK' && x.value !== null && (metric.unit !== 'currency' || x.currency === currency) && x.periodEnd.slice(0, 7) === due);
  if (!point) {
    const waited = (today.getTime() - p.dueDate.getTime()) / 86_400_000;
    return waited < REPORTING_GRACE_DAYS ? out('OPEN', 'The period has ended. We are waiting for the reported figure.') : out('UNVERIFIABLE', 'The company has not reported a figure we can compare for that period.');
  }
  const value = point.value!;
  // Beating a range counts as met, in whichever direction is better for that metric.
  const lowerIsBetter = metric.higherIsBetter === false;
  const [low, high] = [p.targetLow ?? p.targetHigh!, p.targetHigh ?? p.targetLow!];
  const met = metric.higherIsBetter === null ? value >= low && value <= high : lowerIsBetter ? value <= high : value >= low;
  const show = (v: number) => displayValue(v, metric.unit === 'days' || metric.unit === 'count' ? 'count' : metric.unit, currency);
  const target = low === high ? show(low) : `${show(low)} to ${show(high)}`;
  return out(met ? 'MET' : 'MISSED', `${metric.label} was ${show(value)} for the period to ${longDate(point.periodEnd)}. The statement said ${target}.`, point);
}
