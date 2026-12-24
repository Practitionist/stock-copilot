import { METRICS, type MetricDefinition } from '../../contracts/metrics.ts';
import type { ComputedMetric, FinanceInput } from '../../contracts/services.ts';
import { isNumber, roundMoney, roundRatio } from './decimal.ts';
import { Calc } from './metrics/calc.ts';
import { SHAREHOLDING_FORMULAS, STATEMENT_FORMULAS } from './metrics/registry.ts';
import { buildSeries, type Series, toTime } from './periods.ts';

type Slot = Pick<ComputedMetric, 'periodType' | 'periodEnd'>;

const applies = (d: MetricDefinition, input: FinanceInput): boolean => d.appliesTo.includes(input.entityType);
const NO_INPUTS = { statementIds: [], items: [] };

function statementMetric(d: MetricDefinition, series: Series, index: number, input: FinanceInput): ComputedMetric | null {
  const f = STATEMENT_FORMULAS.get(d.key);
  if (!f) return null;
  const { period } = series.entries[index];
  const row = { key: d.key, periodType: series.periodType, periodEnd: period.periodEnd };
  if (!applies(d, input)) return { ...row, value: null, status: 'NOT_APPLICABLE', missing: [], formulaVersion: f.version, inputs: NO_INPUTS };

  const calc = new Calc(series, index, input.entityType, input.price);
  const raw = f.compute(calc);
  const value = d.unit === 'currency' ? roundMoney(raw) : roundRatio(raw);
  if (calc.missing.size === 0 && !isNumber(value)) calc.fail('a finite result');
  const ok = calc.missing.size === 0;
  return {
    ...row, value: ok ? value : null, status: ok ? 'OK' : 'INSUFFICIENT_DATA', missing: [...calc.missing],
    formulaVersion: calc.notes.length ? `${f.version} (${calc.notes.join('; ')})` : f.version,
    inputs: { statementIds: [...calc.statementIds], items: [...calc.items] },
  };
}

function holdingMetric(d: MetricDefinition, slot: Slot, input: FinanceInput): ComputedMetric | null {
  const f = SHAREHOLDING_FORMULAS.get(d.key);
  if (!f) return null;
  const record = input.shareholding.findLast((s) => toTime(s.periodEnd) === toTime(slot.periodEnd));
  const reported = record?.[f.field];
  const ok = isNumber(reported) && reported >= 0 && reported <= 100;
  const reason = !record ? `shareholding filing for ${slot.periodEnd.slice(0, 10)}` : isNumber(reported) ? `${f.field} between 0 and 100` : f.field;
  return {
    key: d.key, ...slot, value: ok ? roundRatio(reported) : null, status: ok ? 'OK' : 'INSUFFICIENT_DATA',
    missing: ok ? [] : [reason], formulaVersion: f.version, inputs: NO_INPUTS,
  };
}

export function computeMetrics(input: FinanceInput): ComputedMetric[] {
  const all = [buildSeries(input.annual, 'ANNUAL'), buildSeries(input.quarterly, 'QUARTER')];
  const rows = all.flatMap((series) =>
    series.entries.flatMap(({ period }, index) =>
      METRICS.flatMap((d) => statementMetric(d, series, index, input) ?? holdingMetric(d, { periodType: series.periodType, periodEnd: period.periodEnd }, input) ?? [])));

  // Shareholding is filed every quarter, often where no statement has the same date.
  const covered = new Set(all[1].entries.map((e) => e.time));
  for (const { periodEnd } of [...input.shareholding].sort((a, b) => toTime(a.periodEnd) - toTime(b.periodEnd))) {
    const time = toTime(periodEnd);
    if (!Number.isFinite(time) || covered.has(time)) continue;
    covered.add(time);
    rows.push(...METRICS.flatMap((d) => holdingMetric(d, { periodType: 'QUARTER', periodEnd }, input) ?? []));
  }
  return rows;
}
