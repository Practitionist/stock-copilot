/**
 * 30 synthetic daily OHLC bars for the RSI(14) / Supertrend(10, 3) golden
 * test. Generated once from a seeded linear congruential generator around a
 * down / up / down drift (no market data, no licensing), rounded to 2 dp and
 * frozen here. The path is chosen so RSI moves both ways and Supertrend flips
 * up and back down inside the window.
 */
export interface OhlcBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

export const OHLC_30: readonly OhlcBar[] = [
  { date: '2026-09-01', open: 249.97, high: 250.22, low: 247.37, close: 248.1 },
  { date: '2026-09-02', open: 247.66, high: 248.66, low: 245.46, close: 246.45 },
  { date: '2026-09-03', open: 246.14, high: 247.53, low: 245.89, close: 246.48 },
  { date: '2026-09-04', open: 246.61, high: 247.02, low: 243.79, close: 244.97 },
  { date: '2026-09-05', open: 244.52, high: 245.04, low: 242.56, close: 243.37 },
  { date: '2026-09-06', open: 243.56, high: 244.3, low: 239.29, close: 240.7 },
  { date: '2026-09-07', open: 240.36, high: 241.89, low: 238.25, close: 240.11 },
  { date: '2026-09-08', open: 240.29, high: 241.14, low: 236.81, close: 237.54 },
  { date: '2026-09-09', open: 237.16, high: 237.75, low: 233.68, close: 234.64 },
  { date: '2026-09-10', open: 234.37, high: 234.68, low: 230.91, close: 231.17 },
  { date: '2026-09-11', open: 230.96, high: 235.09, low: 230.75, close: 234.5 },
  { date: '2026-09-12', open: 234.39, high: 236.99, low: 233.27, close: 235.16 },
  { date: '2026-09-13', open: 235.84, high: 239.33, low: 235.14, close: 239.29 },
  { date: '2026-09-14', open: 239.86, high: 240.37, low: 239.36, close: 239.99 },
  { date: '2026-09-15', open: 240.59, high: 241.61, low: 239.4, close: 240.65 },
  { date: '2026-09-16', open: 241.26, high: 243.34, low: 239.43, close: 242.49 },
  { date: '2026-09-17', open: 243.06, high: 247.46, low: 242.21, close: 246.04 },
  { date: '2026-09-18', open: 246.73, high: 248.55, low: 245.57, close: 248.11 },
  { date: '2026-09-19', open: 247.94, high: 250.98, low: 247.83, close: 250.32 },
  { date: '2026-09-20', open: 250.18, high: 252.52, low: 248.67, close: 250.96 },
  { date: '2026-09-21', open: 251.14, high: 254.17, low: 249.46, close: 253.3 },
  { date: '2026-09-22', open: 252.65, high: 255.89, low: 251.13, close: 254.41 },
  { date: '2026-09-23', open: 253.96, high: 255.54, low: 251.83, close: 253.55 },
  { date: '2026-09-24', open: 253.61, high: 254.05, low: 252.15, close: 252.24 },
  { date: '2026-09-25', open: 252.39, high: 253.08, low: 249.58, close: 250.61 },
  { date: '2026-09-26', open: 250.42, high: 250.99, low: 245.85, close: 247.06 },
  { date: '2026-09-27', open: 247.07, high: 247.16, low: 243.62, close: 244.07 },
  { date: '2026-09-28', open: 244.82, high: 246.16, low: 243.21, close: 244.11 },
  { date: '2026-09-29', open: 244.71, high: 244.72, low: 244.06, close: 244.46 },
  { date: '2026-09-30', open: 244.5, high: 246.06, low: 240.04, close: 240.33 },
];
