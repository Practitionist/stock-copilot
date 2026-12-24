/**
 * Price indicators on daily bars. Conventions follow J. Welles Wilder Jr.,
 * "New Concepts in Technical Trading Systems" (1978) and match TradingView's
 * built-ins (`ta.rma`, `ta.atr`, `ta.rsi`, `ta.supertrend`) so values agree
 * with the charts users compare against. Output arrays align with the input;
 * `null` marks a value that cannot be computed (warm-up, a gap, or bad input).
 *
 * Invalid input is never estimated or repaired:
 * - `period` must be an integer >= 1 (and Supertrend's `multiplier` a finite
 *   number). Otherwise the whole output is `null`, the series equivalent of
 *   insufficient_data.
 * - A non-finite input value (NaN, +/-Infinity) is treated as missing. Any
 *   output whose window includes it is `null`: SMA resumes once the window no
 *   longer contains it; the recursive smoothers (RMA, and therefore ATR, RSI
 *   and Supertrend) restart their warm-up after the gap and re-seed from the
 *   next `period` finite values, as the reference Pine definition of `ta.rma`
 *   does when its previous value is `na`. A single bad value therefore never
 *   poisons the rest of the series, and no value is carried across it.
 *
 * v2: period validation and the non-finite handling above (v1 propagated NaN
 * through the rest of the series and accepted period <= 0 or fractional).
 */
export const INDICATORS_FORMULA_VERSION = 'indicators@2';

export interface Bar {
  date: string;
  high: number;
  low: number;
  close: number;
}

function isValidPeriod(period: number): boolean {
  return Number.isInteger(period) && period >= 1;
}

function nulls(length: number): (number | null)[] {
  return new Array<number | null>(length).fill(null);
}

/** Simple moving average. `null` until `period` values, and wherever the window holds a non-finite value. */
export function sma(values: readonly number[], period: number): (number | null)[] {
  const out = nulls(values.length);
  if (!isValidPeriod(period)) return out;
  let sum = 0; // sum of the finite values in the current window
  let bad = 0; // number of non-finite values in the current window
  for (let i = 0; i < values.length; i += 1) {
    if (Number.isFinite(values[i])) sum += values[i];
    else bad += 1;
    if (i >= period) {
      const leaving = values[i - period];
      if (Number.isFinite(leaving)) sum -= leaving;
      else bad -= 1;
    }
    if (i >= period - 1 && bad === 0) out[i] = sum / period;
  }
  return out;
}

/**
 * Wilder's moving average (RMA), seeded with the SMA of the first `period`
 * values. A non-finite value yields `null` and restarts the warm-up: the next
 * value is seeded from the SMA of the following `period` finite values.
 */
export function rma(values: readonly number[], period: number): (number | null)[] {
  const out = nulls(values.length);
  if (!isValidPeriod(period)) return out;
  let prev: number | null = null;
  let seedSum = 0;
  let seedCount = 0;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (!Number.isFinite(v)) {
      prev = null;
      seedSum = 0;
      seedCount = 0;
      continue;
    }
    if (prev === null) {
      seedSum += v;
      seedCount += 1;
      if (seedCount < period) continue;
      prev = seedSum / period;
    } else {
      prev = (prev * (period - 1) + v) / period;
    }
    out[i] = prev;
  }
  return out;
}

export function trueRange(bars: readonly Bar[]): number[] {
  return bars.map((bar, i) => {
    if (i === 0) return bar.high - bar.low;
    const prevClose = bars[i - 1].close;
    return Math.max(
      bar.high - bar.low,
      Math.abs(bar.high - prevClose),
      Math.abs(bar.low - prevClose)
    );
  });
}

/** Average true range with Wilder smoothing. */
export function atr(bars: readonly Bar[], period: number): (number | null)[] {
  return rma(trueRange(bars), period);
}

/** Relative Strength Index with Wilder smoothing. */
export function rsi(closes: readonly number[], period = 14): (number | null)[] {
  const out = nulls(closes.length);
  if (!isValidPeriod(period) || closes.length <= period) return out;
  const gains: number[] = [];
  const losses: number[] = [];
  for (let i = 1; i < closes.length; i += 1) {
    const change = closes[i] - closes[i - 1];
    gains.push(Math.max(change, 0));
    losses.push(Math.max(-change, 0));
  }
  const avgGain = rma(gains, period);
  const avgLoss = rma(losses, period);
  for (let i = period - 1; i < gains.length; i += 1) {
    const g = avgGain[i];
    const l = avgLoss[i];
    if (g === null || l === null) continue; // warm-up or a gap in the closes
    out[i + 1] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
}

export interface SupertrendPoint {
  value: number;
  direction: 'up' | 'down';
}

/**
 * Supertrend (default 10, 3) as defined by TradingView's `ta.supertrend`:
 * bands at hl2 +/- multiplier x ATR(period, Wilder), carried forward until
 * price closes through them; the line is the lower band in an uptrend and the
 * upper band in a downtrend. The first defined bar starts in a downtrend.
 * After a gap (non-finite bar or ATR warm-up) the bands and direction restart
 * exactly as at the start of the series (`nz(band[1])` = 0, direction down).
 */
export function supertrend(
  bars: readonly Bar[],
  period = 10,
  multiplier = 3
): (SupertrendPoint | null)[] {
  const out: (SupertrendPoint | null)[] = new Array(bars.length).fill(null);
  if (!isValidPeriod(period) || !Number.isFinite(multiplier)) return out;
  const atrValues = atr(bars, period);
  let prevUpper = 0;
  let prevLower = 0;
  let prevValue: number | null = null;
  let prevAtrDefined = false;

  for (let i = 0; i < bars.length; i += 1) {
    const a = atrValues[i];
    const bar = bars[i];
    if (
      a === null ||
      !Number.isFinite(bar.high) ||
      !Number.isFinite(bar.low) ||
      !Number.isFinite(bar.close)
    ) {
      // Gap: restart as at the beginning of the series.
      prevUpper = 0;
      prevLower = 0;
      prevValue = null;
      prevAtrDefined = false;
      continue;
    }
    const hl2 = (bar.high + bar.low) / 2;
    const prevClose = i > 0 ? bars[i - 1].close : bar.close;

    let upper = hl2 + multiplier * a;
    let lower = hl2 - multiplier * a;
    upper = upper < prevUpper || prevClose > prevUpper ? upper : prevUpper;
    lower = lower > prevLower || prevClose < prevLower ? lower : prevLower;

    let direction: 'up' | 'down';
    if (!prevAtrDefined) {
      direction = 'down';
    } else if (prevValue === prevUpper) {
      direction = bar.close > upper ? 'up' : 'down';
    } else {
      direction = bar.close < lower ? 'down' : 'up';
    }

    const value = direction === 'up' ? lower : upper;
    out[i] = { value, direction };
    prevUpper = upper;
    prevLower = lower;
    prevValue = value;
    prevAtrDefined = true;
  }
  return out;
}
