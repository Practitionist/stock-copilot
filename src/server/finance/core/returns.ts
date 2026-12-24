import { isFiniteNumber } from './result.ts';
import { type AnalyticsResult, insufficient, ok } from './result.ts';

export const RETURNS_FORMULA_VERSION = 'returns@1';

/** Compound annual growth rate: (end / start)^(1 / years) - 1. */
export function cagr(start: number, end: number, years: number): number | null {
  if (!isFiniteNumber(start) || !isFiniteNumber(end) || !isFiniteNumber(years)) return null;
  if (start <= 0 || end < 0 || years <= 0) return null;
  return Math.pow(end / start, 1 / years) - 1;
}

export interface DatedValue {
  date: string; // ISO date (YYYY-MM-DD)
  value: number;
}

const DAY_MS = 86_400_000;

/**
 * CAGR over the trailing `years` from a dated series (e.g. adjusted closes),
 * using the last observation on or before `asOf` and the last observation on
 * or before `asOf - years`. Requires real coverage of the start date (within
 * `toleranceDays`); it never extrapolates from a shorter window.
 */
export function trailingCagr(
  series: readonly DatedValue[],
  years: number,
  options: { asOf?: string; toleranceDays?: number } = {}
): AnalyticsResult<{ cagr: number; startDate: string; endDate: string }> {
  const sorted = [...series]
    .filter((p) => isFiniteNumber(p.value))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length < 2) return insufficient(['series (need >= 2 points)'], RETURNS_FORMULA_VERSION);

  const asOfMs = options.asOf ? Date.parse(options.asOf) : Date.parse(sorted[sorted.length - 1].date);
  const end = [...sorted].reverse().find((p) => Date.parse(p.date) <= asOfMs);
  if (!end) return insufficient(['series (no point on or before asOf)'], RETURNS_FORMULA_VERSION);

  const targetStartMs = Date.parse(end.date) - years * 365.25 * DAY_MS;
  const start = [...sorted].reverse().find((p) => Date.parse(p.date) <= targetStartMs);
  const tolerance = (options.toleranceDays ?? 7) * DAY_MS;
  if (!start || targetStartMs - Date.parse(start.date) > tolerance) {
    return insufficient([`series coverage for ${years}y window`], RETURNS_FORMULA_VERSION);
  }

  const exactYears = (Date.parse(end.date) - Date.parse(start.date)) / (365.25 * DAY_MS);
  const value = cagr(start.value, end.value, exactYears);
  if (value === null) return insufficient(['non-positive start value'], RETURNS_FORMULA_VERSION);
  return ok({ cagr: value, startDate: start.date, endDate: end.date }, RETURNS_FORMULA_VERSION);
}
