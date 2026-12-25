import { scaleLinear } from 'd3-scale';
import { formatNumber, formatPercent, type CurrencyCode, type UnitKind } from '@/lib/format';

/** Pure chart maths. x is a percentage of the plot's width, y is in pixels from its top. */
export type Values = readonly (number | null | undefined)[];
export const isNum = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
export const real = (values: Values): number[] => values.filter(isNum);

export interface YScale { y: (value: number) => number; invert: (y: number) => number; ticks: number[]; domain: [number, number]; zero: number | null }

/** `zero` forces the axis to include zero: always for bars, because their length is the value. */
export function yScale(values: Values, height: number, options: { zero?: boolean; ticks?: number; include?: readonly number[] } = {}): YScale {
  const all = [...real(values), ...(options.include ?? []), ...(options.zero ? [0] : [])];
  let min = all.length ? Math.min(...all) : 0;
  let max = all.length ? Math.max(...all) : 1;
  if (min === max) {
    // A flat series still needs a scale. Open it on the side away from zero, or both sides for lines.
    const pad = Math.abs(max) * 0.1 || 1;
    if (options.zero) max = 1; else { min -= pad; max += pad; }
  }
  const s = scaleLinear().domain([min, max]).nice(options.ticks ?? 4).range([height, 0]);
  const [lo, hi] = s.domain() as [number, number];
  return { y: (v) => s(v), invert: (px) => s.invert(px), ticks: s.ticks(options.ticks ?? 4), domain: [lo, hi], zero: lo <= 0 && hi >= 0 ? s(0) : null };
}

/** Centre of each period's slot, as a percentage. */
export const bandCentre = (i: number, count: number): number => ((i + 0.5) / Math.max(1, count)) * 100;

/**
 * Unbroken stretches of data. A missing value always ends a stretch, so no line is ever drawn across it. `breaks` are
 * periods from which the figure is defined differently, so they start a new stretch too.
 */
export function runs(values: Values, breaks: readonly number[] = []): number[][] {
  const out: number[][] = [];
  let run: number[] = [];
  values.forEach((v, i) => {
    if (run.length && breaks.includes(i)) { out.push(run); run = []; }
    if (isNum(v)) { run.push(i); return; }
    if (run.length) out.push(run);
    run = [];
  });
  if (run.length) out.push(run);
  return out;
}

const n = (v: number) => Number(v.toFixed(2));
export interface XY { x: number; y: number }
export function linePaths(values: Values, x: (i: number) => number, y: (v: number) => number, breaks?: readonly number[]): { line: string; points: (XY | null)[]; alone: number[]; runs: number[][] } {
  const points = values.map((v, i) => (isNum(v) ? { x: n(x(i)), y: n(y(v)) } : null));
  const all = runs(values, breaks);
  const line = all.filter((r) => r.length > 1).map((r) => r.map((i, k) => `${k ? 'L' : 'M'}${points[i]!.x} ${points[i]!.y}`).join('')).join('');
  return { line, points, alone: all.filter((r) => r.length === 1).map((r) => r[0]!), runs: all };
}
export function areaPath(values: Values, x: (i: number) => number, y: (v: number) => number, base: number, breaks?: readonly number[]): string {
  return runs(values, breaks).filter((r) => r.length > 1).map((r) => {
    const top = r.map((i, k) => `${k ? 'L' : 'M'}${n(x(i))} ${n(y(values[i]!))}`).join('');
    return `${top}L${n(x(r.at(-1)!))} ${n(base)}L${n(x(r[0]!))} ${n(base)}Z`;
  }).join('');
}

/** One divisor for a whole axis, so ticks and bar labels are short ("478") and the unit is said once ("$ billion"). */
export interface AxisUnit { divisor: number; caption: string | null; suffix: string; tick: (value: number) => string; /** Beside a mark: percentages and amounts keep their decimals, so a row of labels reads evenly (3.0 beside 3.2). */ label: (value: number) => string }
export function axisUnit(values: Values, unit: UnitKind, currency: CurrencyCode = 'INR'): AxisUnit {
  const top = Math.max(0, ...real(values).map(Math.abs));
  let divisor = 1;
  let caption: string | null = null;
  let suffix = '';
  if (unit === 'currency') {
    const [symbol, scales] = currency === 'INR'
      ? ['₹', [[1e12, 'lakh crore'], [1e7, 'crore'], [1e5, 'lakh']] as const] as const
      : ['$', [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']] as const] as const;
    const found = scales.find(([at]) => top >= at);
    divisor = found?.[0] ?? 1;
    caption = found ? `${symbol} ${found[1]}` : symbol;
  } else if (unit === 'percent' || unit === 'finePercent') suffix = '%';
  else if (unit === 'ratio') suffix = '×';
  else if (unit === 'days') caption = 'days';
  const scaled = top / divisor;
  const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  const tick = (v: number) => `${formatNumber(v / divisor, digits, currency)}${suffix}`;
  return { divisor, caption, suffix, tick, label: unit === 'percent' || unit === 'finePercent' ? (v) => formatPercent(v, { digits: unit === 'finePercent' ? 2 : Math.min(digits, 1) }) : unit === 'currency' ? (v) => formatPercent(v / divisor, { digits }).slice(0, -1) : tick };
}

/** Labels that fit when each needs `need` px and the plot is `width` px: keep every nth, counting back from the newest. */
export function keepEvery(count: number, need: number, width: number): number {
  return Math.max(1, Math.ceil((count * need) / Math.max(1, width)));
}
export const isKept = (i: number, count: number, every: number): boolean => (count - 1 - i) % every === 0;
/** Rough width of a 13px label. Good enough to decide whether it fits. */
export const textWidth = (text: string): number => Math.ceil(text.length * 7);

export interface Limit { value: number; /** Which side of the limit is fine. */ holds: 'above' | 'below'; /** True for "above" and "below" without "or equal": being exactly on the limit then breaks it. */ strict?: boolean; label?: string }
/** Being exactly on the limit holds, unless it is strict. Missing periods are not checked, so they can neither hold nor break. */
export const holds = (value: number, limit: Limit): boolean => ((value === limit.value ? !limit.strict : limit.holds === 'above' ? value > limit.value : value < limit.value));
export function checkLimit(values: Values, limit: Limit): { checked: number; broken: number[]; latest: boolean | null } {
  const broken = values.flatMap((v, i) => (isNum(v) && !holds(v, limit) ? [i] : []));
  const last = values.at(-1);
  return { checked: real(values).length, broken, latest: isNum(last) ? holds(last, limit) : null };
}
/** What the limit would have done in the periods on the chart, in one sentence. */
export function pastInWords(values: Values, periods: readonly { short: string }[], limit: Limit): string {
  const result = checkLimit(values, limit);
  if (result.checked === 0) return 'There is no figure to check yet.';
  if (result.broken.length === 0) return result.checked === 1 ? 'Held in the one period we can check.' : `Held in all ${result.checked} periods we can check.`;
  return `Broken in ${result.broken.length} of ${result.checked} periods${result.broken.length <= 3 ? ` (${result.broken.map((i) => periods[i]!.short).join(', ')})` : ''}.`;
}
