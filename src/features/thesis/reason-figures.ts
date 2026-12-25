import { fromMetrics } from '../../components/charts/from-metrics.ts';
import { real, type Limit } from '../../components/charts/geometry/scale.ts';
import type { ChartSource, ChartTable, CurrencyCode, Period, Series, UnitKind } from '../../components/charts/types.ts';
import { cell } from '../../components/charts/tables.ts';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import type { ClaimStatus } from '../../contracts/thesis.ts';
import { formatPeriod } from '../../lib/format.ts';
import { currencyInText, type Operator } from '../../server/thesis/check.ts';
import { asTwelveMonths, coversTwelveMonths } from '../company/figures.ts';
import { OPERATOR_WORDS, preview, type Measure, type PeriodType } from './measures.ts';

export const PERIODS_SHOWN = 8;
export type YearResult = Exclude<ClaimStatus, 'UNCHECKED'>;

export interface ReasonFigures {
  periods: Period[]; series: Series; unit: UnitKind; currency?: CurrencyCode; source: ChartSource;
  /** Ends and step of a draggable limit: a little beyond the figures, in round numbers. */
  range: { min: number; max: number; step: number };
}
const FINEST: Record<UnitKind, number> = { percent: 0.1, finePercent: 0.01, ratio: 0.01, score: 0.01, days: 1, count: 1, currency: 1e5 };

function rangeOf(values: readonly (number | null)[], unit: UnitKind): ReasonFigures['range'] {
  const known = real(values);
  const lo = Math.min(...known), hi = Math.max(...known);
  const span = hi - lo || Math.abs(hi) * 0.4 || 10 * FINEST[unit];
  const rough = span / 50;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(FINEST[unit], power * (rough / power >= 5 ? 5 : rough / power >= 2 ? 2 : 1));
  const round = (v: number, how: (n: number) => number) => Number((how(v / step) * step).toPrecision(12));
  // Figures that never went below zero do not need room for limits that do.
  const from = lo - span * 0.35;
  return { min: round(lo >= 0 ? Math.max(0, from) : from, Math.floor), max: round(hi + span * 0.35, Math.ceil), step };
}

/** The measure over time, ready to draw. Null when there are not two figures to join. */
export function reasonFigures(m: Measure, periodType: PeriodType): ReasonFigures | null {
  const definition = METRIC_BY_KEY.get(m.key);
  if (!definition) return null;
  let c = fromMetrics({ series: [{ definition, history: m.points, latest: null }], periodType, limit: PERIODS_SHOWN });
  if (coversTwelveMonths(m.key)) c = asTwelveMonths(c, periodType);
  const series = c.series[0];
  if (!series || real(series.values).length < 2 || (m.unit === 'currency' && !c.currency)) return null;
  return { periods: c.periods, series: { ...series, name: m.label.replace(' (EBIT)', ''), color: 1 }, unit: m.unit, currency: c.currency, source: c.source, range: rangeOf(series.values, m.unit) };
}

export const toLimit = (operator: Operator, value: number): Limit => ({ value, holds: operator === 'GTE' || operator === 'GT' ? 'above' : 'below', strict: operator === 'GT' || operator === 'LT', label: 'Your limit' });
/** A limit far from every figure would press the line flat, so it is said in words instead of drawn. */
export function fits(f: ReasonFigures, value: number): boolean {
  const known = real(f.series.values);
  const lo = Math.min(...known), hi = Math.max(...known);
  const room = 2 * (hi - lo || Math.abs(hi) || 1);
  return value >= lo - room && value <= hi + room;
}
/** The limit a sentence names in another currency is not compared, here or in the check. */
export const comparable = (f: ReasonFigures, text: string): boolean => {
  const written = f.unit === 'currency' ? currencyInText(text) : null;
  return !written || written === f.currency;
};

/** What the server's own rule says for each period on the chart, using only what was known by then. */
export function resultsOver(m: Measure, periodType: PeriodType, operator: Operator, threshold: number, periods: readonly Period[], text?: string): YearResult[] {
  const mine = m.points.filter((p) => p.periodType === periodType);
  return periods.map(({ label }) => {
    const at = mine.find((p) => label.endsWith(formatPeriod(p.periodEnd)));
    return at ? preview({ ...m, points: mine.filter((p) => p.periodEnd <= at.periodEnd) }, periodType, operator, threshold, text).result : 'NO_DATA';
  });
}
export const RESULT_WORDS: Record<YearResult, string> = { HOLDS: 'Held', WEAKENING: 'Held, but close or getting closer', BROKEN: 'Broken', NO_DATA: 'No figure' };
const RUN_WORDS: Record<YearResult, string> = { HOLDS: 'held', WEAKENING: 'held but was close or getting closer', BROKEN: 'broken', NO_DATA: 'no figure' };
/** The row of marks as a sentence: "2019 to 2024 held, 2025 broken". */
export function marksInWords(periods: readonly Period[], results: readonly YearResult[]): string {
  const runs: { from: string; to: string; result: YearResult }[] = [];
  results.forEach((result, i) => {
    const last = runs.at(-1);
    if (last?.result === result) last.to = periods[i].short; else runs.push({ from: periods[i].short, to: periods[i].short, result });
  });
  return runs.map((r) => `${r.from}${r.to === r.from ? '' : ` to ${r.to}`} ${RUN_WORDS[r.result]}`).join(', ');
}

/** "Held in 6 of the 8 years we can check". Counts what the chart draws, so close calls count as held. */
export function heldTitle(results: readonly YearResult[], periodType: PeriodType, would = false): string {
  const checked = results.filter((r) => r !== 'NO_DATA').length;
  const held = checked - results.filter((r) => r === 'BROKEN').length;
  const noun = periodType === 'ANNUAL' ? 'year' : 'quarter';
  const verb = would ? 'Would have held' : 'Held';
  if (checked === 0) return `No ${noun} can be checked against this limit`;
  const no = would ? 'Would not have held' : 'Did not hold';
  if (checked === 1) return `${held ? verb : no} in the one ${noun} we can check`;
  if (held === 0) return `${no} in any of the ${checked} ${noun}s we can check`;
  return held === checked ? `${verb} in all ${checked} ${noun}s we can check` : `${verb} in ${held} of the ${checked} ${noun}s we can check`;
}

export function reasonTable(caption: string, f: ReasonFigures, results: readonly YearResult[] | null): ChartTable {
  return {
    caption, columns: ['Period', f.series.name, ...(results ? ['Against your limit'] : [])],
    rows: f.periods.map((p, i) => ({ label: p.label, cells: [cell(f.series.values[i], f.unit, f.currency, f.series.reasons?.[i]), ...(results ? [{ text: RESULT_WORDS[results[i]] }] : [])] })).reverse(),
  };
}
export const subtitleFor = (f: ReasonFigures, periodType: PeriodType): string => `${f.series.name}, ${periodType === 'ANNUAL' ? 'by financial year' : 'by quarter'}`;
/** Says which side every figure is on when the limit is too far away to draw. */
export function farAway(f: ReasonFigures, operator: Operator, value: number): string {
  return `Your limit is far ${real(f.series.values).every((v) => v < value) ? 'above' : 'below'} every figure here, so the chart leaves it out. The reason holds while the figure is ${OPERATOR_WORDS[operator]} it.`;
}
