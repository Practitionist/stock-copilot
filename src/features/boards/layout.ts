import type { BlockType, BoardSeries, ResolvedBlock } from '../../contracts/board.ts';

/** Blocks that need the whole width to be read. The others can stand side by side. */
const WIDE: ReadonlySet<BlockType> = new Set<BlockType>(['tiles', 'compare', 'statements', 'screen', 'moneyFlow', 'scenario']);

/** A chart split into several small ones needs the room as well. */
const needsRow = (b: { type: BlockType }) => { const data = b.type === 'chart' ? (b as Partial<Extract<ResolvedBlock, { type: 'chart' }>>).data : null; return WIDE.has(b.type) || (data != null && data.kind !== 'rank' && !data.focus && data.series.length > MOST_LINES); };

/** Puts two narrow neighbours beside each other. One left without a neighbour takes the row, so no row is half empty. */
export function arrange<T extends { type: BlockType }>(blocks: readonly T[]): { block: T; wide: boolean }[] {
  const out: { block: T; wide: boolean }[] = [];
  let run: T[] = [];
  const close = () => { run.forEach((block, i) => out.push({ block, wide: run.length % 2 === 1 && i === run.length - 1 })); run = []; };
  for (const block of blocks) {
    if (needsRow(block)) { close(); out.push({ block, wide: true }); } else run.push(block);
  }
  close();
  return out;
}

/** Notes that would be repeated under one block after another. They are said once for the whole board. */
export function sharedNotes(blocks: readonly Pick<ResolvedBlock, 'notes'>[]): string[] {
  const seen = new Map<string, number>();
  for (const b of blocks) for (const n of new Set(b.notes)) seen.set(n, (seen.get(n) ?? 0) + 1);
  return [...seen].flatMap(([note, times]) => (times > 1 ? [note] : []));
}

export const MOST_LINES = 4;
export interface Panel { /** Null when there is only one panel and the heading says it all. */ title: string | null; series: BoardSeries[] }
/**
 * More than four lines cannot be told apart, so they become several small charts: one for each measure when that is
 * enough, otherwise one for each company. The panels are drawn on one scale, or they could not be compared.
 */
export function panels(series: readonly BoardSeries[], names: { company: (id: string) => string; measure: (key: string) => string }): Panel[] {
  if (series.length <= MOST_LINES) return [{ title: null, series: [...series] }];
  const measures = Map.groupBy(series, (s) => s.metricKey), companies = Map.groupBy(series, (s) => s.companyId);
  const byMeasure = measures.size > 1 && [...measures.values()].every((g) => g.length <= MOST_LINES);
  const groups = byMeasure ? [...measures].map(([key, g]) => ({ title: names.measure(key), series: g })) : [...companies].map(([id, g]) => ({ title: names.company(id), series: g }));
  // Inside a panel the title already says one half of "Infosys, net margin". A company keeps its colour from panel to panel.
  const order = [...companies.keys()];
  return groups.map((g) => ({ title: g.title, series: g.series.map((s) => (byMeasure ? { ...s, name: names.company(s.companyId), color: (order.indexOf(s.companyId) % 7) + 1 as BoardSeries['color'] } : { ...s, name: names.measure(s.metricKey) })) }));
}
/** The lowest and highest figure of all panels, for their common scale. */
export function reach(series: readonly BoardSeries[]): number[] {
  const known = series.flatMap((s) => s.values.filter((v) => v !== null));
  return known.length ? [Math.min(...known), Math.max(...known)] : [];
}
