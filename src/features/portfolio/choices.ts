import type { ImportPreview } from '../../contracts/portfolio.ts';
import { lotsByCompany, type Lot } from '../../server/portfolio/merge.ts';

export type Choices = Record<string, string>;
type Row = ImportPreview['rows'][number];

const hasGoodNumbers = (r: Row): r is Row & { quantity: number; avgCost: number } => r.quantity !== null && r.quantity > 0 && r.avgCost !== null && r.avgCost >= 0;
/** A line the person can rescue by saying which company they meant. */
export const needsChoice = (r: Row) => !r.match && r.candidates.length > 0 && hasGoodNumbers(r);

/** The instrument a line will be saved as, or null when it is left out. A choice must be one of that line's candidates. */
export function chosenId(row: Row, choices: Choices): string | null {
  if (row.match) return row.error || !hasGoodNumbers(row) ? null : row.match.id;
  if (!needsChoice(row)) return null;
  return row.candidates.find((c) => c.id === choices[String(row.line)])?.id ?? null;
}

/** What the file adds up to for each company, with the choices made so far. */
export const lotsOf = (rows: readonly Row[], choices: Choices): Map<string, Lot> =>
  lotsByCompany(rows.flatMap((r) => { const id = chosenId(r, choices); return id && hasGoodNumbers(r) ? [{ id, lot: { quantity: r.quantity, avgCost: r.avgCost } }] : []; }));
