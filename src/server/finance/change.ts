import { calculate } from './calculations.ts';

/** Rounded as `displayValue` rounds it, which differs from Math.round for 1.005. */
const printed = (v: number) => Number(v.toLocaleString('en-US', { maximumFractionDigits: 2, useGrouping: false }));
/** Percentage points from one percentage to another, from the two figures as they are shown, so that a reader who subtracts gets the same. */
export function pointsBetween(from: number, to: number): { points: number; formulaVersion: string } {
  const r = calculate('percentage_point_change', { startPct: printed(from), endPct: printed(to) })!;
  return { points: printed(r.value), formulaVersion: r.formulaVersion };
}
/** The year a change is counted from and the one it is counted to, out of the years that most of the group has. */
export interface ChangeYears { from: number; to: number }
/** From how many companies on a year can be put in order. */
export const ENOUGH = 3;
/**
 * The newest year that enough of a group have. One company without it is named and left out: it must not take the others
 * back a year. One entry for each figure.
 */
export function sharedYear(held: readonly number[]): number | null {
  const count = [...Map.groupBy(held, (y) => y)].map(([y, all]) => [y, all.length] as const), need = Math.min(ENOUGH, Math.max(0, ...count.map(([, n]) => n)));
  return count.filter(([, n]) => n >= need).map(([y]) => y).sort((a, b) => a - b).at(-1) ?? null;
}
/** The year closest to one we do not have. Of two that are equally close the older. */
export const nearestYear = (asked: number, held: readonly number[]): number | null => [...held].sort((a, b) => Math.abs(a - asked) - Math.abs(b - asked) || a - b)[0] ?? null;
/**
 * The one rule for which year a comparison of a group is about: the year that was asked for when enough of them have it,
 * else the nearest that enough have, and the newest when none was asked ("now", "latest"). The board, the places, the
 * sentences and the notes all ask here. When it is not the year that was asked, the answer says so first.
 */
export function yearCompared(asked: number | null, held: readonly number[]): number | null {
  if (asked === null) return sharedYear(held);
  const enough = held.filter((y) => held.filter((x) => x === y).length >= ENOUGH);
  return enough.includes(asked) ? asked : nearestYear(asked, enough) ?? sharedYear(held);
}
