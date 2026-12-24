import { UNIT_FACTORS, type LineMapping, type MappedBy, type Place, type ReadCell, type ReadPeriod, type ReadReport, type ReadRow, type ReadTable, type ReportBasis, type ReportEdits } from '../../contracts/report.ts';
import type { EntityKind, LineItem, StatementItems } from '../../contracts/metrics.ts';
import { sumMoney } from '../finance/decimal.ts';
import { Dec } from '../finance/decimal.ts';
import { mapLines } from './read/lines.ts';
import { parseFigure } from './read/numbers.ts';

/** Turns what was read, with the person's corrections, into figures in full units. Pure: the browser never sends a figure, only corrections. */
export const BASES = ['CONSOLIDATED', 'STANDALONE'] as const;
export const NO_EDITS: ReportEdits = { units: {}, cells: {}, rows: [], leftOut: [] };
/** Printed in rupees whatever the unit of the page is. */
export const PER_SHARE: ReadonlySet<LineItem> = new Set(['eps']);
/** Cash paid out. It is printed with or without brackets, and we keep the amount. */
const PAID_OUT: ReadonlySet<LineItem> = new Set(['capex']);

export interface Traced { value: number; from: { text: string; places: Place[]; sign: 1 | -1; typed: boolean }[]; by: MappedBy }
export interface Accounts {
  basis: ReportBasis; tables: ReadTable[]; periods: ReadPeriod[]; currency: 'INR' | 'USD'; mapping: LineMapping[]; leftOut: ReadonlySet<LineItem>;
  /** By year end. Lines that are left out are not here. */
  items: Map<string, StatementItems>; traced: Map<string, Partial<Record<LineItem, Traced>>>;
}

export const cellKey = (rowId: string, period: number) => `${rowId}:${period}`;
/** The tables as the person corrected them. */
export function editedTables(read: ReadReport, edits: ReportEdits): ReadTable[] {
  return read.tables.map((t) => {
    const unit = edits.units[t.id];
    const rows = t.rows.map((r): ReadRow => ({ ...r, cells: r.cells.map((c, i): ReadCell | null => { const text = edits.cells[cellKey(r.id, i)]; return text === undefined ? c : { text, value: parseFigure(text), places: c?.places ?? r.places }; }) }));
    return { ...t, rows, unit: unit ? { text: `${unit}, chosen by you`, factor: UNIT_FACTORS[unit], currency: t.unit?.currency ?? 'INR' } : t.unit };
  });
}
export const entityOfReport = (read: ReadReport, edits: ReportEdits): EntityKind => edits.entityType ?? read.entityType;

function mappingOf(read: ReadReport, tables: readonly ReadTable[], basis: ReportBasis, edits: ReportEdits): LineMapping[] {
  const entity = entityOfReport(read, edits);
  const base = entity === read.entityType || entity === 'INSURER' ? read.mapping[basis] : mapLines(tables, entity);
  const own = new Map(edits.rows.filter((r) => r.basis === basis && tables.some((t) => t.rows.some((x) => x.id === r.rowId))).map((r): [LineItem, LineMapping] => [r.item, { item: r.item, sources: [{ rowId: r.rowId, sign: 1 }], by: 'PERSON' }]));
  return [...base.filter((m) => !own.has(m.item)), ...own.values()];
}

/** Each set of accounts in the report: what was found for every line and year. */
export function accountsOf(read: ReadReport, edits: ReportEdits = NO_EDITS): Accounts[] {
  const all = editedTables(read, edits);
  return BASES.flatMap((basis): Accounts[] => {
    const tables = all.filter((t) => t.basis === basis);
    if (!tables.length) return [];
    const rows = new Map(tables.flatMap((table) => table.rows.map((row) => [row.id, { row, table }] as const)));
    const periods = [...new Map(tables.flatMap((t) => t.periods).map((p) => [p.end, p])).values()].sort((a, b) => b.end.localeCompare(a.end));
    const mapping = mappingOf(read, tables, basis, edits);
    const leftOut = new Set(edits.leftOut.filter((l) => l.basis === basis).map((l) => l.item));
    const traced: Accounts['traced'] = new Map(periods.map((p) => [p.end, {}]));
    for (const m of mapping) if (!leftOut.has(m.item)) for (const { end } of periods) {
      const parts = m.sources.map(({ rowId, sign }) => {
        const found = rows.get(rowId), at = found?.table.periods.findIndex((p) => p.end === end) ?? -1, cell = at >= 0 ? found!.row.cells[at] : null;
        const factor = PER_SHARE.has(m.item) ? 1 : found?.table.unit?.factor;
        // One unread part, or a page whose unit nobody named, leaves the whole line empty.
        return cell && cell.value !== null && factor !== undefined ? { cell, sign, amount: new Dec(cell.value).times(factor).toNumber(), typed: edits.cells[cellKey(rowId, at)] !== undefined } : null;
      });
      if (!parts.length || parts.some((p) => p === null)) continue;
      const whole = parts.filter((p) => p !== null), sum = sumMoney(whole.map((p) => p.sign * p.amount));
      traced.get(end)![m.item] = { value: PAID_OUT.has(m.item) ? Math.abs(sum) : sum, by: m.by, from: whole.map((p) => ({ text: p.cell.text, places: p.cell.places, sign: p.sign, typed: p.typed })) };
    }
    const items = new Map([...traced].map(([end, line]) => [end, Object.fromEntries(Object.entries(line).map(([k, t]) => [k, t!.value])) as StatementItems]));
    return [{ basis, tables, periods, currency: tables.find((t) => t.unit)?.unit!.currency ?? 'INR', mapping, leftOut, items, traced }];
  });
}
