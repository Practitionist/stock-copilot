import type { LineItem, StatementItems } from '../../contracts/metrics.ts';
import { LINE_ITEMS } from '../../contracts/metrics.ts';
import { isNumber } from './decimal.ts';

const NOT_MONEY: ReadonlySet<LineItem> = new Set(['eps', 'sharesOutstanding']);
/** lakh vs crore, rupees vs lakh, rupees vs crore. */
const SUSPECT_POWERS = [2, 5, 7] as const;
const TOLERANCE = 0.3; // in log10, i.e. within about 2x of the factor
const MIN_ITEMS = 3;
const MIN_SHARE = 0.6;

/**
 * Factor (100, 1e5 or 1e7) by which most money items moved together between two periods, else null.
 * One item moving 100x can be real; most of the statement doing so by the same factor is a unit mix-up.
 */
export function unitScaleJump(previous: StatementItems, current: StatementItems): number | null {
  const moves = LINE_ITEMS.flatMap((item) => {
    const a = previous[item];
    const b = current[item];
    return !NOT_MONEY.has(item) && isNumber(a) && isNumber(b) && a !== 0 && b !== 0 ? [Math.log10(Math.abs(b / a))] : [];
  });
  if (moves.length < MIN_ITEMS) return null;
  for (const power of SUSPECT_POWERS) {
    for (const signed of [power, -power]) {
      const hits = moves.filter((x) => Math.abs(x - signed) <= TOLERANCE).length;
      if (hits >= MIN_ITEMS && hits / moves.length >= MIN_SHARE) return 10 ** power;
    }
  }
  return null;
}
