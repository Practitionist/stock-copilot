import type { LineItem } from '../../contracts/metrics.ts';
import { UNIT_FACTORS, type FigureLine, type ReadReport, type ReportBasisView, type ReportEdits, type ReportFiguresView, type UnitName } from '../../contracts/report.ts';
import { checksOf, type OtherReport } from './checks.ts';
import { accountsOf, cellKey, editedTables, entityOfReport, PER_SHARE } from './figures.ts';
import { lineName, NAMED, REVENUE_OF_LENDER, yearLabel } from './names.ts';
import { WANTED } from './read/lines.ts';

type Filled = Pick<ReportFiguresView, 'accounts' | 'tables' | 'spare' | 'entityType' | 'notes' | 'edits' | 'printed'>;
const unitName = (factor: number | undefined): UnitName | null => (Object.entries(UNIT_FACTORS).find(([, f]) => f === factor)?.[0] as UnitName | undefined) ?? null;

/** Everything the review screen shows, worked out again from what was read and what the person changed. Pure. */
export function viewOf(read: ReadReport, edits: ReportEdits, others: readonly OtherReport[]): Filled {
  const entityType = entityOfReport(read, edits);
  const accounts = accountsOf(read, edits), used = new Set<string>();
  const views = accounts.map((a): ReportBasisView => {
    const rows = new Map(a.tables.flatMap((table) => table.rows.map((row) => [row.id, { row, table }] as const)));
    const order = (m: { item: LineItem }) => NAMED.indexOf(m.item);
    const lines = [...a.mapping].sort((x, y) => order(x) - order(y)).map((m): FigureLine => {
      m.sources.forEach((s) => used.add(s.rowId));
      return {
        item: m.item, ...lineName(m.item), ...(m.item === 'revenue' && entityType !== 'GENERAL' ? { label: REVENUE_OF_LENDER } : {}), by: m.by, leftOut: a.leftOut.has(m.item), perShare: PER_SHARE.has(m.item), values: a.periods.map((p) => a.items.get(p.end)?.[m.item] ?? null),
        parts: m.sources.flatMap((s) => {
          const found = rows.get(s.rowId);
          return found ? [{ ...s, label: found.row.label, places: found.row.places, cells: a.periods.map((p) => { const at = found.table.periods.findIndex((x) => x.end === p.end), c = at >= 0 ? found.row.cells[at] : null; return { text: c?.text ?? null, places: c?.places ?? [], column: at >= 0 ? at : null, typed: at >= 0 && edits.cells[cellKey(s.rowId, at)] !== undefined }; }) }] : [];
        }),
      };
    });
    const missing = entityType === 'INSURER' ? [] : WANTED[entityType].filter((item) => !a.mapping.some((m) => m.item === item)).map((item) => ({ item, label: lineName(item).label }));
    return { basis: a.basis, basisStated: a.tables.every((t) => t.basisStated), periods: a.periods.map((p) => ({ ...p, label: yearLabel(p.end) })), currency: a.currency, lines, checks: checksOf(a, others), missing };
  });
  const tables = editedTables(read, edits);
  return {
    entityType, notes: read.notes, printed: read.printed ?? {}, edits, accounts: views,
    tables: tables.map(({ id, kind, basis, title, pages, unit }) => ({ id, kind, basis, title, pages, unit, unitName: unitName(unit?.factor) })),
    spare: tables.flatMap((t) => { const all = accounts.find((a) => a.basis === t.basis)!; return t.rows.filter((r) => r.label && !used.has(r.id) && r.cells.some((c) => c !== null)).map((r) => ({ rowId: r.id, basis: t.basis, kind: t.kind, label: r.label, texts: all.periods.map((p) => r.cells[t.periods.findIndex((x) => x.end === p.end)]?.text ?? null), places: r.places })); }),
  };
}
export const failedChecks = (accounts: readonly Pick<ReportBasisView, 'checks'>[]): number => accounts.reduce((n, a) => n + a.checks.filter((c) => c.status === 'FAILED').length, 0);
