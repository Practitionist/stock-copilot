import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ComputedMetric, LineItem } from '../../contracts/index.ts';
import { definitionBreakFor, readDefinition } from './definition-breaks.ts';

const ends = new Map([['a', '2022-12-31'], ['b', '2023-12-31'], ['c', '2024-12-31']]);
const metric = (key: string, items: LineItem[], statementIds: string[], periodEnd = '2024-12-31'): ComputedMetric => ({ key, periodType: 'ANNUAL', periodEnd, value: 1, status: 'OK', missing: [], formulaVersion: 'v', inputs: { statementIds, items } });
const cut = (item: LineItem) => [{ item, periodType: 'ANNUAL' as const, from: '2024-12-31', label: 'FY2024' }];

describe('definition breaks', () => {
  it('stop growth, long-run growth, scores and averages that use both sides', () => {
    for (const [key, items, item] of [['revenue_growth_yoy', ['revenue'], 'revenue'], ['profit_cagr_3y', ['netIncome'], 'netIncome'], ['beneish_m', ['revenue', 'sga'], 'sga'], ['piotroski_f', ['netIncome', 'grossProfit'], 'grossProfit'], ['roic', ['ebit', 'totalDebt'], 'totalDebt']] as [string, LineItem[], LineItem][])
      assert.deepEqual(definitionBreakFor(metric(key, items, ['b', 'c']), cut(item), ends), { items: [item], since: 'FY2024' }, key);
  });
  it('leave alone what uses one side only', () => {
    assert.equal(definitionBreakFor(metric('revenue_growth_yoy', ['revenue'], ['a', 'b'], '2023-12-31'), cut('revenue'), ends), null);
    assert.equal(definitionBreakFor(metric('receivable_days', ['revenue', 'receivables'], ['b', 'c']), cut('revenue'), ends), null, 'last year’s balance is used, last year’s revenue is not');
    assert.equal(definitionBreakFor(metric('roe', ['netIncome', 'shareholdersEquity'], ['b', 'c']), cut('revenue'), ends), null);
  });
  it('reads stored notes defensively', () => assert.deepEqual([readDefinition({ revenue: 1 }), readDefinition(null), readDefinition({ definition: { breaks: ['nonsense'], redefined: [] } })], Array(3).fill({ breaks: [], redefined: [] })));
});
