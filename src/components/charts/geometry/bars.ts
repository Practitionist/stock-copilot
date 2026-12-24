import { isNum, type Values, type YScale } from './scale';

export interface Bar { top: number; height: number; negative: boolean }
/** From the zero line to the value. Null stays null: an absent bar, not a flat one. */
export function bar(value: number | null | undefined, s: YScale): Bar | null {
  if (!isNum(value)) return null;
  const zero = s.y(0);
  const end = s.y(value);
  return { top: Math.min(zero, end), height: Math.abs(zero - end), negative: value < 0 };
}

export interface Stack { segments: ({ from: number; to: number } | null)[]; high: number; low: number; missing: boolean }
/** Positive parts stack up from zero and negative parts stack down, so a loss never hides inside a total. */
export function stack(parts: Values): Stack {
  let high = 0;
  let low = 0;
  const segments = parts.map((v) => {
    if (!isNum(v) || v === 0) return null;
    if (v > 0) { const from = high; high += v; return { from, to: high }; }
    const from = low; low += v; return { from, to: low };
  });
  return { segments, high, low, missing: parts.some((v) => !isNum(v)) };
}
export interface Share { index: number; from: number; share: number }
/** Parts of one whole as percentages. Only positive parts can be a share of a whole; the rest are left out and reported. */
export function shares(values: Values): { parts: Share[]; total: number; left: number[] } {
  const total = values.reduce<number>((sum, v) => sum + (isNum(v) && v > 0 ? v : 0), 0);
  let from = 0;
  const parts: Share[] = [];
  const left: number[] = [];
  values.forEach((v, index) => {
    if (!isNum(v) || v < 0) { left.push(index); return; }
    if (v === 0 || total === 0) return;
    const share = (v / total) * 100;
    parts.push({ index, from, share });
    from += share;
  });
  return { parts, total, left };
}
