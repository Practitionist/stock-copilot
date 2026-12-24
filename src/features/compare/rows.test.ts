import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CompanyView } from '../../contracts/company.ts';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { buildGroups, differences, reportingCurrency } from './rows.ts';

const company = (id: string, entityType: 'GENERAL' | 'BANK', currency: 'INR' | 'USD', periodEnd: string) => ({
  instrument: { id, entityType, currency },
  metrics: [{ definition: METRIC_BY_KEY.get('roe'), latest: { key: 'roe', periodEnd, value: 12, status: 'OK' }, history: [] }],
}) as unknown as CompanyView;

test('a measure that does not apply to a lender says so, and differences are called out', () => {
  const list = [company('a', 'GENERAL', 'INR', '2026-03-31'), company('b', 'BANK', 'USD', '2025-12-31')];
  const rows = buildGroups(list).flatMap((g) => g.rows);
  assert.equal(rows.find((r) => r.metric.key === 'receivable_days')!.cells[1].kind, 'not_applicable');
  assert.equal(rows.find((r) => r.metric.key === 'receivable_days')!.cells[0].kind, 'none');
  assert.equal(rows.find((r) => r.metric.key === 'nim')!.cells[0].kind, 'not_applicable');
  assert.equal(differences(list).length, 3);
  assert.deepEqual(differences([list[0]]), []);
});
test('amounts are labelled and compared by what each company reports in', () => {
  const indian = company('a', 'GENERAL', 'INR', '2026-03-31'), dollars = company('b', 'GENERAL', 'INR', '2026-03-31');
  dollars.metrics.push({ definition: METRIC_BY_KEY.get('revenue')!, latest: { key: 'revenue', value: 5, currency: 'USD', periodEnd: '2026-03-31' }, history: [] } as unknown as CompanyView['metrics'][number]);
  assert.deepEqual([reportingCurrency(indian), reportingCurrency(dollars)], ['INR', 'USD']);
  assert.match(differences([indian, dollars])[0], /not converted/);
});
