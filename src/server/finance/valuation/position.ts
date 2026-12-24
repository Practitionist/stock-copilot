import { isNumber, roundRatio, show } from '../decimal.ts';

/** Below this many observations a percentile says more about the sample than about the company. */
export const MIN_SAMPLE = 5;

export interface RangePosition {
  percentile: number; min: number; median: number; max: number; sampleSize: number;
  /** Factual sentence. It says where a figure sits and never whether that is good or bad. */
  description: string;
}

/** Percentile rank with ties counted as half: 100 x (below + 0.5 x equal) / n. Null for a small or unusable sample. */
export function percentileRank(value: number, sample: readonly (number | null)[]): number | null {
  const s = sample.filter(isNumber);
  if (!isNumber(value) || s.length < MIN_SAMPLE) return null;
  const below = s.filter((x) => x < value).length;
  const equal = s.filter((x) => x === value).length;
  return roundRatio((100 * (below + equal / 2)) / s.length);
}

export function median(sample: readonly number[]): number | null {
  const s = sample.filter(isNumber).sort((a, b) => a - b);
  if (s.length === 0) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function where(value: number, min: number, max: number, percentile: number): string {
  if (min === max && value === min) return 'at the only level seen';
  if (value > max) return 'above the whole range';
  if (value < min) return 'below the whole range';
  if (percentile >= 75) return 'in the top quarter';
  if (percentile > 50) return 'in the upper half';
  if (percentile === 50) return 'in the middle';
  if (percentile > 25) return 'in the lower half';
  return 'in the bottom quarter';
}

function position(value: number, sample: readonly (number | null)[], label: string, of: string): RangePosition | null {
  const s = sample.filter(isNumber);
  const percentile = percentileRank(value, s);
  const mid = median(s);
  if (percentile === null || mid === null) return null;
  const [min, max] = [Math.min(...s), Math.max(...s)];
  return {
    percentile, min, median: roundRatio(mid), max, sampleSize: s.length,
    description: `${label} of ${show(value)} is ${where(value, min, max, percentile)} of ${of} (${show(min)} to ${show(max)}, middle value ${show(mid)}).`,
  };
}

/** Where today's figure sits among the company's own past figures. Pass history without the current value. */
export const ownHistoryPosition = (label: string, value: number, history: readonly (number | null)[]): RangePosition | null =>
  position(value, history, label, `its own ${history.filter(isNumber).length} past readings`);

/** Where a figure sits among comparable companies. Pass peers without the company itself. */
export const peerPosition = (label: string, value: number, peers: readonly (number | null)[]): RangePosition | null =>
  position(value, peers, label, `${peers.filter(isNumber).length} peers`);
