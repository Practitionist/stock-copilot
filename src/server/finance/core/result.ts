/**
 * Every analytics function returns either a computed value with the version of
 * the formula that produced it, or an explicit "insufficient data" result that
 * names the missing inputs. Nothing is estimated, clamped or invented
 * (ADR-0002, ADR-0007).
 */
export type AnalyticsResult<T> =
  | { status: 'ok'; value: T; formulaVersion: string }
  | { status: 'insufficient_data'; missing: string[]; formulaVersion: string };

export function ok<T>(value: T, formulaVersion: string): AnalyticsResult<T> {
  return { status: 'ok', value, formulaVersion };
}

export function insufficient<T>(
  missing: string[],
  formulaVersion: string
): AnalyticsResult<T> {
  return { status: 'insufficient_data', missing, formulaVersion };
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Names of required fields that are missing or non-finite on `record`. */
export function missingFields<K extends string>(
  record: Partial<Record<K, number | null | undefined>>,
  fields: readonly K[],
  prefix = ''
): string[] {
  return fields
    .filter((field) => !isFiniteNumber(record[field]))
    .map((field) => `${prefix}${field}`);
}

/** Division that returns null instead of Infinity/NaN for a zero or missing denominator. */
export function safeDivide(
  numerator: number | null | undefined,
  denominator: number | null | undefined
): number | null {
  if (!isFiniteNumber(numerator) || !isFiniteNumber(denominator)) return null;
  if (denominator === 0) return null;
  return numerator / denominator;
}
