import { calculate } from './calculations.ts';

const printed = (v: number) => Math.round(v * 100) / 100;
/** Percentage points from one percentage to another, from the two figures as they are shown, so that a reader who subtracts gets the same. */
export function pointsBetween(from: number, to: number): { points: number; formulaVersion: string } {
  const r = calculate('percentage_point_change', { startPct: printed(from), endPct: printed(to) })!;
  return { points: printed(r.value), formulaVersion: r.formulaVersion };
}
/** The year a change is counted from and the one it is counted to, out of the years that most of the group has. */
export interface ChangeYears { from: number; to: number }
/** The newest year that all of a group have, or else that most of them have. The board and the answer count to the same one. One entry for each figure. */
export function sharedYear(held: readonly number[]): number | null {
  return [...Map.groupBy(held, (y) => y)].sort((a, b) => b[1].length - a[1].length || b[0] - a[0])[0]?.[0] ?? null;
}
