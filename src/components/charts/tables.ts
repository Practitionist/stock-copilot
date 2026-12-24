import { formatByUnit, formatDate, formatPercent, type CurrencyCode, type UnitKind } from '@/lib/format';
import type { Flow } from './geometry/flow';
import { isNum } from './geometry/scale';
import type { ChartTable, Period, Series, TableCell } from './types';

/** The table behind each chart, built from the same input so the two cannot disagree. */
export const cell = (v: number | null | undefined, unit: UnitKind, currency: CurrencyCode = 'INR', reason?: string | null): TableCell =>
  ({ text: formatByUnit(v, unit, currency), raw: isNum(v) ? v : null, reason });

export function seriesTable(input: { caption: string; periods: readonly Period[]; series: readonly (Series & { unit?: UnitKind })[]; unit: UnitKind; currency?: CurrencyCode }): ChartTable {
  return {
    caption: input.caption,
    columns: ['Period', ...input.series.map((s) => s.name)],
    // Newest first: on a phone the latest figure is visible without scrolling.
    rows: input.periods.map((p, i) => ({ label: p.label, cells: input.series.map((s) => cell(s.values[i], s.unit ?? input.unit, input.currency, s.reasons?.[i])) })).reverse(),
  };
}
export function flowTable(caption: string, flow: Flow, currency: CurrencyCode): ChartTable {
  return {
    caption, columns: ['Line', 'Amount', 'Share of sales'],
    rows: flow.nodes.map((n) => { const v = n.kind === 'loss' ? -n.value : n.value; return { label: n.label, cells: [cell(v, 'currency', currency), { text: formatPercent((v / flow.revenue) * 100), raw: (v / flow.revenue) * 100 }] }; }),
  };
}
export function partsTable(caption: string, parts: readonly { name: string; value: number | null; reason?: string | null }[], unit: UnitKind, currency?: CurrencyCode): ChartTable {
  return { caption, columns: ['Part', 'Value'], rows: parts.map((p) => ({ label: p.name, cells: [cell(p.value, unit, currency, p.reason)] })) };
}
export function gridTable(caption: string, first: string, columns: readonly string[], rows: readonly { label: string; values: readonly (number | null)[]; reasons?: readonly (string | null)[] }[], unit: UnitKind, currency?: CurrencyCode): ChartTable {
  return { caption, columns: [first, ...columns], rows: rows.map((r) => ({ label: r.label, cells: columns.map((_, i) => cell(r.values[i], unit, currency, r.reasons?.[i])) })) };
}
export interface Measure { name: string; unit: UnitKind; currency?: CurrencyCode }
export function pointsTable(caption: string, x: Measure, y: Measure, points: readonly { label: string; x: number | null; y: number | null }[]): ChartTable {
  return { caption, columns: ['Company', x.name, y.name], rows: points.map((p) => ({ label: p.label, cells: [cell(p.x, x.unit, x.currency), cell(p.y, y.unit, y.currency)] })) };
}
export function eventsTable(caption: string, events: readonly { date: string; title: string; status: string; detail?: string }[]): ChartTable {
  return { caption, columns: ['Date', 'Event', 'Result'], rows: [...events].sort((a, b) => b.date.localeCompare(a.date)).map((e) => ({ label: formatDate(e.date), cells: [{ text: e.detail ? `${e.title}. ${e.detail}` : e.title }, { text: e.status }] })) };
}
