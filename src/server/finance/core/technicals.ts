/**
 * Daily-candle technicals: DMA50, DMA200 and Supertrend(10,3), computed with
 * the textbook implementations in `indicators.ts`. This is the only place they
 * are produced; the snapshot is literally the last point of the series, so a
 * chart and a card over the same candles cannot disagree (GitHub #56).
 *
 * Nothing is estimated: with fewer bars than a window needs the value is
 * `null` (DMA200 needs 200 daily bars).
 */
import { sma, supertrend, INDICATORS_FORMULA_VERSION, type Bar } from './indicators.ts';

export const DMA_SHORT_PERIOD = 50;
export const DMA_LONG_PERIOD = 200;
export const SUPERTREND_ATR_PERIOD = 10;
export const SUPERTREND_MULTIPLIER = 3;

export const TECHNICALS_FORMULA_VERSION = `technicals@2(${INDICATORS_FORMULA_VERSION})`;

/** One real daily OHLCV bar from the quote provider. */
export interface DailyCandle extends Bar {
  /** Trading date, YYYY-MM-DD (exchange-local session date as reported). */
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Reported volume; null when the provider did not report one. */
  volume: number | null;
}

/** Which side of the price the line is on. A description of past prices, not a call. */
export type SupertrendDirection = 'up' | 'down';

export interface TechnicalSeriesPoint {
  date: string;
  dma50: number | null;
  dma200: number | null;
  supertrendLevel: number | null;
  supertrendDirection: SupertrendDirection | null;
}

export type TechnicalsSource = 'computed-from-daily-candles' | 'unavailable';

export interface TechnicalSnapshot {
  dma50: number | null;
  dma200: number | null;
  supertrendLevel: number | null;
  supertrendDirection: SupertrendDirection | null;
  source: TechnicalsSource;
  /** Human-readable provenance, e.g. "computed from 248 daily candles". */
  sourceLabel: string;
  /** Date of the last candle used (YYYY-MM-DD); null when unavailable. */
  asOf: string | null;
  barCount: number;
  formulaVersion: string;
  /** Why some or all values are null; null when every value was computed. */
  unavailableReason: string | null;
}

function round2(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

/**
 * Per-bar DMA50, DMA200 and Supertrend(10,3). Output aligns with `candles`.
 * Values are rounded to 2 decimals here, once, so every consumer sees the
 * identical number.
 */
export function computeTechnicalSeries(
  candles: readonly DailyCandle[]
): TechnicalSeriesPoint[] {
  const closes = candles.map((c) => c.close);
  const dma50 = sma(closes, DMA_SHORT_PERIOD);
  const dma200 = sma(closes, DMA_LONG_PERIOD);
  const st = supertrend(candles, SUPERTREND_ATR_PERIOD, SUPERTREND_MULTIPLIER);
  return candles.map((c, i) => {
    const point = st[i];
    return {
      date: c.date,
      dma50: round2(dma50[i]),
      dma200: round2(dma200[i]),
      supertrendLevel: point ? round2(point.value) : null,
      supertrendDirection: point ? point.direction : null,
    };
  });
}

export function unavailableTechnicals(reason: string): TechnicalSnapshot {
  return {
    dma50: null,
    dma200: null,
    supertrendLevel: null,
    supertrendDirection: null,
    source: 'unavailable',
    sourceLabel: 'Not available',
    asOf: null,
    barCount: 0,
    formulaVersion: TECHNICALS_FORMULA_VERSION,
    unavailableReason: reason,
  };
}

/** Snapshot = the last point of `computeTechnicalSeries` over the same candles. */
export function snapshotFromSeries(
  series: readonly TechnicalSeriesPoint[],
  providerLabel: string
): TechnicalSnapshot {
  const last = series[series.length - 1];
  if (!last) {
    return unavailableTechnicals(`No daily candles were returned by ${providerLabel}.`);
  }
  const missing: string[] = [];
  if (last.dma50 === null) missing.push(`DMA50 needs ${DMA_SHORT_PERIOD} daily bars`);
  if (last.dma200 === null) missing.push(`DMA200 needs ${DMA_LONG_PERIOD} daily bars`);
  if (last.supertrendLevel === null) {
    missing.push(`Supertrend(${SUPERTREND_ATR_PERIOD},${SUPERTREND_MULTIPLIER}) needs ${SUPERTREND_ATR_PERIOD + 1}+ daily bars`);
  }
  const anyValue =
    last.dma50 !== null || last.dma200 !== null || last.supertrendLevel !== null;
  return {
    dma50: last.dma50,
    dma200: last.dma200,
    supertrendLevel: last.supertrendLevel,
    supertrendDirection: last.supertrendDirection,
    source: anyValue ? 'computed-from-daily-candles' : 'unavailable',
    sourceLabel: anyValue
      ? `computed from ${series.length} ${providerLabel} daily candles`
      : 'Not available',
    asOf: last.date,
    barCount: series.length,
    formulaVersion: TECHNICALS_FORMULA_VERSION,
    unavailableReason:
      missing.length > 0
        ? `Only ${series.length} daily bars available: ${missing.join('; ')}.`
        : null,
  };
}

export function computeTechnicalSnapshot(
  candles: readonly DailyCandle[],
  providerLabel: string
): TechnicalSnapshot {
  return snapshotFromSeries(computeTechnicalSeries(candles), providerLabel);
}
