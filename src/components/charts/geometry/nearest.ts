/** On its own so that the hover layer in the browser does not pull in d3. */
/** A box in the plot: x and width in percent, y and height in pixels. */
export interface Box { x: number; y: number; w: number; h: number }

/** The nearest mark to the pointer. Being inside one wins; among nested ones, the smallest. */
export function nearest(boxes: readonly Box[], px: number, py: number, width: number, reach = 40): number | null {
  let best: number | null = null;
  let bestDistance = Infinity;
  let bestArea = Infinity;
  boxes.forEach((b, i) => {
    const left = (b.x / 100) * width;
    const w = (b.w / 100) * width;
    const dx = Math.max(left - px, 0, px - left - w);
    const dy = Math.max(b.y - py, 0, py - b.y - b.h);
    const d = Math.hypot(dx, dy);
    const area = w * b.h;
    if (d < bestDistance || (d === bestDistance && area < bestArea)) { best = i; bestDistance = d; bestArea = area; }
  });
  return bestDistance <= reach ? best : null;
}
