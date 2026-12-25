/** Moves labels apart until each has `gap` to the next, as little as possible, inside [from, to]. `at` is sorted; so is what comes back. */
export function spread(at: readonly number[], gap: number, from: number, to: number): number[] {
  // Neighbours that would touch become one group, centred on where its members want to be.
  const groups: { sum: number; size: number }[] = [];
  const top = (g: { sum: number; size: number }) => { const height = (g.size - 1) * gap, want = g.sum / g.size - height / 2; return Math.max(from, Math.min(to - height, want)); };
  for (const y of at) {
    groups.push({ sum: y, size: 1 });
    while (groups.length > 1) {
      const [a, b] = groups.slice(-2);
      if (top(a) + a.size * gap <= top(b)) break;
      groups.splice(-2, 2, { sum: a.sum + b.sum, size: a.size + b.size });
    }
  }
  return groups.flatMap((g) => Array.from({ length: g.size }, (_, i) => top(g) + i * gap));
}
