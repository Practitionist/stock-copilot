import { hierarchy, treemap, treemapSquarify } from 'd3-hierarchy';
import { scaleLinear, scaleLog } from 'd3-scale';
import type { Box } from './nearest';
import { isNum, real, type Values } from './scale';

export interface ScatterAxis { at: (v: number) => number; ticks: number[]; domain: [number, number] }
/** Log scale is for things like company size. Values at or below zero cannot be placed on it. */
export function scatterAxis(values: Values, range: [number, number], kind: 'linear' | 'log' = 'linear'): ScatterAxis {
  const all = kind === 'log' ? real(values).filter((v) => v > 0) : real(values);
  let min = all.length ? Math.min(...all) : 1;
  let max = all.length ? Math.max(...all) : 10;
  if (kind === 'log') {
    if (min === max) { min /= 2; max *= 2; }
    const s = scaleLog().domain([min, max]).nice().range(range);
    const powers = s.ticks().filter((t) => Math.abs(Math.log10(t) - Math.round(Math.log10(t))) < 1e-9);
    return { at: (v) => s(v), ticks: powers, domain: s.domain() as [number, number] };
  }
  if (min === max) { const pad = Math.abs(min) * 0.1 || 1; min -= pad; max += pad; }
  const pad = (max - min) * 0.06;
  const s = scaleLinear().domain([min - pad, max + pad]).nice(5).range(range);
  return { at: (v) => s(v), ticks: s.ticks(5), domain: s.domain() as [number, number] };
}

export interface PlacedLabel { i: number; end: boolean }
/**
 * Names beside dots, on the side with room. A name that would cover another name, or a dot that is not its own, is left
 * out: the readout and the list still have it. With `avoidDots` false, a name may cover a dot when neither side is free. `x` is a percentage of `width`, `y` is in pixels.
 */
export function placeLabels(dots: readonly { x: number; y: number }[], names: readonly { i: number; width: number }[], width: number, avoidDots = true): PlacedLabel[] {
  const taken: { l: number; r: number; y: number }[] = [];
  const out: PlacedLabel[] = [];
  for (const { i, width: w } of names) {
    const { y } = dots[i]!, x = (dots[i]!.x / 100) * width;
    const free = (clearOfDots: boolean) => [false, true].find((end) => {
      const [l, r] = end ? [x - 15 - w, x - 15] : [x + 15, x + 15 + w];
      return l >= -8 && r <= width + 8 && !taken.some((t) => l < t.r + 6 && r > t.l - 6 && Math.abs(t.y - y) < 17)
        && !(clearOfDots && dots.some((d, k) => k !== i && Math.abs(d.y - y) < 15 && (d.x / 100) * width > (end ? l - 7 : x) && (d.x / 100) * width < (end ? x : r + 7)));
    });
    const side = free(true) ?? (avoidDots ? undefined : free(false));
    if (side === undefined) continue;
    taken.push(side ? { l: x - 15 - w, r: x - 15, y } : { l: x + 15, r: x + 15 + w, y });
    out.push({ i, end: side });
  }
  return out;
}

/** Area is the value, so only positive values can be drawn. `aspect` is width / height of the space it will fill. */
export function treeBoxes(values: Values, aspect: number, height: number): (Box | null)[] {
  const data = { children: values.map((v, i) => ({ i, v: isNum(v) && v > 0 ? v : 0 })).filter((d) => d.v > 0) };
  const out: (Box | null)[] = values.map(() => null);
  if (data.children.length === 0) return out;
  type D = { i?: number; v?: number; children?: { i: number; v: number }[] };
  const root = hierarchy<D>(data).sum((d) => d.v ?? 0).sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const width = aspect * height;
  const laid = treemap<D>().tile(treemapSquarify.ratio(1.3)).size([width, height])(root);
  for (const leaf of laid.leaves()) out[leaf.data.i!] = { x: (leaf.x0 / width) * 100, y: leaf.y0, w: ((leaf.x1 - leaf.x0) / width) * 100, h: leaf.y1 - leaf.y0 };
  return out;
}

export interface GroupBox { name: string; box: Box }
/** A treemap in two levels: one block per group, its items inside under a strip for the name. Small blocks get no strip. */
export function groupedBoxes(values: Values, groups: readonly string[], aspect: number, height: number, strip = 22): { boxes: (Box | null)[]; blocks: GroupBox[] } {
  const names = [...new Set(groups)];
  const of = (name: string) => values.map((v, i) => (groups[i] === name && isNum(v) && v > 0 ? v : null));
  const outer = treeBoxes(names.map((n) => of(n).reduce<number>((s, v) => s + (v ?? 0), 0)), aspect, height);
  const boxes: (Box | null)[] = values.map(() => null);
  const blocks = names.flatMap((name, g): GroupBox[] => {
    const box = outer[g];
    if (!box) return [];
    const top = box.h >= strip * 2 ? strip : 0;
    const inner = box.h - top;
    treeBoxes(of(name), ((box.w / 100) * aspect * height) / inner, inner).forEach((sub, i) => {
      if (sub) boxes[i] = { x: box.x + (sub.x * box.w) / 100, y: box.y + top + sub.y, w: (sub.w * box.w) / 100, h: sub.h };
    });
    return [{ name, box: { ...box, h: top } }];
  });
  return { boxes, blocks };
}

export type HeatStep = -3 | -2 | -1 | 0 | 1 | 2 | 3;
/** Same distance either side of `middle` gets the same strength of colour. `limit` is the value at which colour stops deepening. */
export function heatStep(value: number, middle: number, limit: number): HeatStep {
  if (limit <= 0) return 0;
  const t = (value - middle) / limit;
  if (Math.abs(t) < 0.08) return 0;
  const size = Math.abs(t) <= 1 / 3 ? 1 : Math.abs(t) <= 2 / 3 ? 2 : 3;
  return (Math.sign(t) * size) as HeatStep;
}
/** One extreme company must not wash out the rest: take the 90th percentile of the distances, not the largest. */
export function heatLimit(values: Values, middle = 0): number {
  const d = real(values).map((v) => Math.abs(v - middle)).sort((a, b) => a - b);
  return d.length ? d[Math.min(d.length - 1, Math.floor(d.length * 0.9))]! : 0;
}
/** Dates on a line, kept at least `gap` percent apart by moving later rows down, never by moving a date. */
export function timeRows(dates: readonly string[], gap: number): { x: number; row: number }[] {
  const times = dates.map((d) => new Date(d).getTime());
  const min = Math.min(...times);
  const span = Math.max(...times) - min;
  const ends: number[] = [];
  const order = times.map((t, i) => ({ t, i })).sort((a, b) => a.t - b.t);
  const out: { x: number; row: number }[] = Array(dates.length);
  for (const { t, i } of order) {
    const x = span === 0 ? 50 : ((t - min) / span) * 100;
    let row = ends.findIndex((e) => x - e >= gap);
    if (row === -1) { row = ends.length; ends.push(x); } else ends[row] = x;
    out[i] = { x, row };
  }
  return out;
}
