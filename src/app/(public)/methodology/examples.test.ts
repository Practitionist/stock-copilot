import assert from 'node:assert/strict';
import { test } from 'node:test';
import { METRIC_BY_KEY, METRIC_KEYS } from '../../../contracts/metrics.ts';
import { buildExample, LENDER_SPECS, SPECS, type ExampleCompany, type ExampleLine } from './examples.ts';
import { FORMULAS } from './formulas.ts';

const line = (periodEnd: string, values: ExampleLine['values'], currency = 'INR'): ExampleLine => ({ periodEnd, currency, values, source: 'test', sourceUrl: null });
const company = (name: string, lines: ExampleLine[], metrics: ExampleCompany['metrics']): ExampleCompany => ({ name, href: `/companies/TEST/${name}`, lines, metrics });
const spec = (key: string) => [...SPECS, ...LENDER_SPECS].find((s) => s.key === key)!;

test('every metric has a formula, and no formula is for an unknown metric', () => {
  assert.deepEqual(Object.keys(FORMULAS).sort(), [...METRIC_KEYS].sort());
  for (const s of [...SPECS, ...LENDER_SPECS]) assert.equal(s.unit, METRIC_BY_KEY.get(s.key)!.unit, s.key);
});

test('the answer shown is the stored one, not one worked out here', () => {
  const made = buildExample(spec('net_margin'), [company('A', [line('2025-03-31', { revenue: 2e9, netIncome: 5e8 })], [{ key: 'net_margin', periodEnd: '2025-03-31', value: 24.9 }])])!;
  assert.equal(made.result, '24.9%');
  assert.equal(made.sum, '₹50 crore ÷ ₹200 crore');
  assert.deepEqual(made.bars.map((b) => b.value), [2e9, 5e8]);
});

test('a company missing an input or the answer is passed over', () => {
  const noAnswer = company('A', [line('2025-03-31', { revenue: 10, netIncome: 1 })], []);
  const noInput = company('B', [line('2025-03-31', { revenue: 10 })], [{ key: 'net_margin', periodEnd: '2025-03-31', value: 10 }]);
  const good = company('C', [line('2025-03-31', { revenue: 10, netIncome: 1 }, 'USD')], [{ key: 'net_margin', periodEnd: '2025-03-31', value: 10 }]);
  assert.equal(buildExample(spec('net_margin'), [noAnswer, noInput, good])!.company.name, 'C');
  assert.equal(buildExample(spec('net_margin'), [noAnswer, noInput]), null);
});

test('an average needs the year just before, not an older one', () => {
  const metrics = [{ key: 'roe', periodEnd: '2025-03-31', value: 20 }];
  const now = line('2025-03-31', { shareholdersEquity: 100, netIncome: 20 });
  assert.equal(buildExample(spec('roe'), [company('A', [now, line('2023-03-31', { shareholdersEquity: 90 })], metrics)]), null);
  assert.ok(buildExample(spec('roe'), [company('A', [now, line('2024-03-31', { shareholdersEquity: 90 })], metrics)]));
});

test('capital spending is drawn as an amount whichever sign it is filed with', () => {
  const made = buildExample(spec('fcf'), [company('A', [line('2025-03-31', { operatingCashFlow: 30, capex: -10 })], [{ key: 'fcf', periodEnd: '2025-03-31', value: 20 }])])!;
  assert.deepEqual(made.bars.map((b) => b.value), [30, 10]);
});
