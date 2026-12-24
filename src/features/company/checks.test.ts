import assert from 'node:assert/strict';
import test from 'node:test';
import type { MetricSeries } from '../../contracts/company.ts';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import type { ComputedMetric } from '../../contracts/services.ts';
import { detectRedFlags } from '../../server/finance/red-flags.ts';
import { checksFor, flagParts } from './checks.ts';

const series = (key: string, values: [string, number | null][]): MetricSeries => {
  const history = values.map(([periodEnd, value]) => ({ key, periodType: 'ANNUAL' as const, periodEnd, value, currency: null, status: value === null ? 'INSUFFICIENT_DATA' as const : 'OK' as const, reason: value === null ? 'Not reported.' : null, formulaVersion: 'v', provenance: null }));
  return { definition: METRIC_BY_KEY.get(key)!, history, latest: history[0] };
};
const computed = (all: MetricSeries[]): ComputedMetric[] => all.flatMap((s) => s.history.map((p) => ({ key: p.key, periodType: p.periodType, periodEnd: p.periodEnd, value: p.value, status: p.status, missing: [], formulaVersion: 'v', inputs: { statementIds: [], items: [] } })));

test('a check says flag, clear or not run, in step with the rules themselves', () => {
  const metrics = [
    series('receivable_days', [['2026-03-31', 40], ['2025-03-31', 30]]), series('inventory_days', [['2026-03-31', 31], ['2025-03-31', 30]]), series('interest_cover', [['2026-03-31', null]]),
    series('net_income', [['2026-03-31', 10], ['2025-03-31', 10], ['2024-03-31', 10]]), series('ocf', [['2026-03-31', 2], ['2025-03-31', 9], ['2024-03-31', 9]]),
  ];
  const checks = checksFor({ metrics, redFlags: detectRedFlags(computed(metrics), 'GENERAL'), entityType: 'GENERAL', country: 'US' });
  assert.deepEqual(checks.map((c) => [c.id, c.state, c.value]), [['cash-behind-profit', 'flag', '67%'], ['receivables-outpacing-sales', 'flag', '40 days'], ['inventory-outpacing-sales', 'clear', '31 days'], ['interest-cover', 'unknown', null]]);
  assert.equal(checks[3].reason, 'Not reported.');
});
test('a reading more than a year older than the newest figures is not a result', () => {
  const metrics = [series('interest_cover', [['2026-03-31', null], ['2023-03-31', 29]]), series('net_income', [['2026-03-31', 10]])];
  const cover = checksFor({ metrics, redFlags: [], entityType: 'GENERAL', country: 'US' }).find((c) => c.id === 'interest-cover')!;
  assert.deepEqual([cover.state, cover.value], ['unknown', null]);
});
test('one year alone cannot pass a check that compares two', () => {
  const [bad] = checksFor({ metrics: [series('gross_npa', [['2026-03-31', 1.2]])], redFlags: [], entityType: 'BANK', country: 'US' });
  assert.equal(bad.state, 'unknown');
});
test('every rule explanation splits into meaning, trigger and ordinary reasons', () => {
  const metrics = [series('receivable_days', [['2026-03-31', 40], ['2025-03-31', 30]]), series('beneish_m', [['2026-03-31', -1]]), series('altman_z', [['2026-03-31', 0.5]]), series('interest_cover', [['2026-03-31', 1]]), series('promoter_pledge', [['2026-03-31', 60]])];
  const flags = detectRedFlags(computed(metrics), 'GENERAL');
  assert.equal(flags.length, 5);
  for (const f of flags) { const p = flagParts(f.explanation); assert.ok(p.when && p.ordinary && p.means.endsWith('.'), f.id); }
  assert.deepEqual(flagParts('Plain text.'), { means: 'Plain text.', when: null, ordinary: null });
});
