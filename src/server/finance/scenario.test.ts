import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LINE_ITEMS } from '../../contracts/metrics.ts';
import type { ScenarioResult } from '../../contracts/scenario.ts';
import { projectScenario, SCENARIO_VERSION, type ScenarioInput, type ScenarioYear } from './scenario.ts';

const year = (periodEnd: string, values: Partial<ScenarioYear['values']>, over: Partial<ScenarioYear> = {}): ScenarioYear =>
  ({ periodEnd, currency: 'INR', breaks: [], values: { ...Object.fromEntries([...LINE_ITEMS, 'operatingExpenses'].map((k) => [k, null])), ...values } as ScenarioYear['values'], ...over });
/** 1,000 of sales after three years of 10% growth. Every ratio is a round number. */
const LATEST = { revenue: 1000, ebit: 200, pretaxIncome: 210, taxExpense: 52.5, netIncome: 157.5, capex: -50, depreciation: 30, receivables: 80, inventory: 20, operatingCashFlow: 190 };
const COMPANY = [year('2026-03-31', LATEST), year('2025-03-31', { revenue: 909.09 }), year('2024-03-31', { revenue: 826.45 }), year('2023-03-31', { revenue: 1000 / 1.331 })];
const BANK_NOW = { revenue: 76, netInterestIncome: 47.5, provisions: 9.5, pretaxIncome: 28.5, taxExpense: 7.125, netIncome: 21.375, grossAdvances: 1000 };
const BANK = [year('2026-03-31', BANK_NOW), year('2025-03-31', { grossAdvances: 900 }), year('2024-03-31', { grossAdvances: 850 }), year('2023-03-31', { grossAdvances: 1000 / 1.331 })];

function run(over: Partial<ScenarioInput> = {}): ScenarioResult {
  const r = projectScenario({ entityType: 'GENERAL', years: COMPANY, assumptions: {}, ahead: 2, ...over });
  assert.ok(!('error' in r), JSON.stringify(r));
  return r;
}
const measure = (r: ScenarioResult, key: string) => r.measures.find((m) => m.key === key)!;
const assumption = (r: ScenarioResult, key: string) => r.assumptions.find((a) => a.key === key)!;
const error = (over: Partial<ScenarioInput>) => { const r = projectScenario({ entityType: 'GENERAL', years: COMPANY, assumptions: {}, ahead: 2, ...over }); assert.ok('error' in r); return r.error; };

describe('a company that carries on as now', () => {
  it('takes every assumption from the accounts and says where it is from', () => {
    const r = run();
    assert.deepEqual(Object.fromEntries(r.assumptions.map((a) => [a.key, [a.now.value, a.used.origin]])), {
      revenueGrowth: [10, 'WORKED_OUT'], operatingMargin: [20, 'REPORTED'], taxRate: [25, 'REPORTED'], capex: [5, 'REPORTED'], workingCapital: [10, 'REPORTED'], otherIncome: [1, 'REPORTED'], depreciation: [3, 'REPORTED'],
    });
    assert.match(assumption(r, 'revenueGrowth').now.how, /over the last 3 years, from ₹751.31 to ₹1,000/);
    assert.equal(r.formulaVersion, SCENARIO_VERSION);
    assert.deepEqual([r.reportedEnds.at(-1), ...r.aheadEnds], ['2026-03-31', '2027-03-31', '2028-03-31']);
  });
  it('matches the sums done by hand', () => {
    const r = run();
    // Year 1: 1000 x 1.1 = 1100; x 20% = 220; + 1% = 231 before tax; less 25% = 173.25; + 33 - 55 - (110 - 100) = 141.25.
    // Year 2: 1210; 242; 254.1; 190.575; + 36.3 - 60.5 - 11 = 155.375.
    assert.deepEqual(measure(r, 'revenue').now, [1100, 1210]);
    assert.deepEqual(measure(r, 'operatingProfit').now, [220, 242]);
    assert.deepEqual(measure(r, 'netProfit').now, [173.25, 190.58]);
    assert.deepEqual(measure(r, 'freeCashFlow').now, [141.25, 155.38]);
    assert.deepEqual(measure(r, 'operatingMargin').now, [20, 20]);
    assert.deepEqual(measure(r, 'netMargin').now, [15.75, 15.75]);
    // Nothing was changed, so both cases are the same.
    for (const m of r.measures) assert.deepEqual(m.yours, m.now);
    // Reported cash flow is the company's own: 190 - 50.
    assert.equal(measure(r, 'freeCashFlow').reported.at(-1), 140);
  });
});

describe('a person’s own assumptions', () => {
  it('match the sums done by hand and leave the first case alone', () => {
    const r = run({ assumptions: { revenueGrowth: 20, operatingMargin: 18, capex: 8, workingCapital: 12 }, ahead: 1 });
    // 1200; 216; + 12 = 228; less 25% = 171; + 36 - 96 - (144 - 100) = 67.
    assert.deepEqual(['revenue', 'operatingProfit', 'netProfit', 'freeCashFlow'].map((k) => measure(r, k).yours[0]), [1200, 216, 171, 67]);
    assert.equal(measure(r, 'freeCashFlow').now[0], 141.25);
    assert.deepEqual([assumption(r, 'capex').used, assumption(r, 'taxRate').used], [{ value: 8, origin: 'YOURS' }, { value: 25, origin: 'REPORTED' }]);
  });
  it('gives no tax back on a loss', () => {
    const r = run({ assumptions: { operatingMargin: -10 }, ahead: 1 });
    assert.equal(measure(r, 'netProfit').yours[0], -99); // -110 + 11
  });
  it('are used as they are shown, with two decimals', () => {
    const r = run({ assumptions: { operatingMargin: 18.126 }, ahead: 1 });
    assert.equal(assumption(r, 'operatingMargin').used.value, 18.13);
    assert.equal(measure(r, 'operatingProfit').yours[0], 199.43);
  });
  it('are refused outside their limits, in plain words', () => {
    assert.match(error({ assumptions: { taxRate: 61 } }), /Tax rate must be between 0% and 60%/);
    assert.match(error({ assumptions: { revenueGrowth: Number.NaN } }), /Revenue growth/);
    for (const ahead of [0, 6, 1.5]) assert.match(error({ ahead }), /1 to 5 years/);
  });
});

describe('gaps', () => {
  it('leave out only what depends on them, and say why', () => {
    const years = [year('2026-03-31', { ...LATEST, capex: null }), ...COMPANY.slice(1)];
    const r = run({ years, ahead: 1 });
    assert.deepEqual([measure(r, 'freeCashFlow').now, measure(r, 'netProfit').now], [[null], [173.25]]);
    assert.match(measure(r, 'freeCashFlow').why.now!, /Needs capital spending. The accounts we hold do not show what it spent/);
    // The person can fill the gap in their own case.
    const mine = run({ years, ahead: 1, assumptions: { capex: 5 } });
    assert.deepEqual([measure(mine, 'freeCashFlow').now[0], measure(mine, 'freeCashFlow').yours[0]], [null, 141.25]);
  });
  it('count unpaid bills alone when no stock is reported', () => {
    const r = run({ years: [year('2026-03-31', { ...LATEST, inventory: null }), ...COMPANY.slice(1)] });
    assert.equal(assumption(r, 'workingCapital').now.value, 8);
    assert.match(assumption(r, 'workingCapital').now.how, /reports no stock/);
  });
  it('use fewer years of growth, and say so', () => {
    const r = run({ years: COMPANY.slice(0, 2), ahead: 1 });
    assert.match(assumption(r, 'revenueGrowth').now.how, /Growth in the last year/);
    assert.equal(run({ years: COMPANY.slice(0, 1) }).assumptions[0].now.value, null);
  });
  it('never measure growth across a change of definition, currency or a missing year', () => {
    const broken = [COMPANY[0], { ...COMPANY[1], breaks: ['revenue' as const] }, ...COMPANY.slice(2)];
    const now = assumption(run({ years: broken }), 'revenueGrowth').now;
    assert.match(now.how, /in the last year.*not like for like/);
    assert.match(now.since!, /over the last year only, since the way it counts revenue changed/);
    assert.equal(assumption(run({ years: [COMPANY[0], { ...COMPANY[1], currency: 'USD' }, COMPANY[3]] }), 'revenueGrowth').now.value, null);
    assert.equal(run({ years: [COMPANY[0], COMPANY[3]] }).reportedEnds.length, 1);
  });
  it('do not carry on a growth rate that is off the scale, and do not cut it down either', () => {
    const r = run({ years: [COMPANY[0], year('2025-03-31', { revenue: 100 })] });
    assert.equal(assumption(r, 'revenueGrowth').now.value, null);
    assert.match(assumption(r, 'revenueGrowth').now.reason!, /900% is outside the range/);
    assert.match(measure(r, 'revenue').why.now!, /Needs revenue growth a year/);
  });
  it('stop when there is nothing to start from', () => {
    assert.match(error({ years: [] }), /no yearly accounts/);
    assert.match(error({ years: [year('2026-03-31', { ebit: 5 })] }), /do not show revenue/);
    assert.match(error({ entityType: 'INSURER' }), /not supported for insurers yet/);
  });
});

describe('a bank', () => {
  const bank = (over: Partial<ScenarioInput> = {}) => run({ entityType: 'BANK', years: BANK, ahead: 1, ...over });
  it('has its own small set of assumptions', () => {
    assert.deepEqual(Object.fromEntries(bank().assumptions.map((a) => [a.key, a.now.value])), { taxRate: 25, loanGrowth: 10, marginOnLoans: 5, creditCost: 1, costToIncome: 50, feeIncome: 60 });
    assert.ok(!bank().measures.some((m) => m.key === 'freeCashFlow'));
  });
  it('matches the sums done by hand', () => {
    // Loans 1100, average 1050; interest 52.5; income 84; less half = 42; less 10.5 = 31.5; less 25% = 23.625.
    assert.deepEqual(bank().measures.map((m) => m.now[0]), [84, 42, 23.63, 28.125]);
    // No growth and double the bad loans: 50; 80; 40; less 20 = 20; less 25% = 15.
    assert.deepEqual(bank({ assumptions: { loanGrowth: 0, creditCost: 2 } }).measures.map((m) => m.yours[0]), [80, 40, 15, 18.75]);
    assert.deepEqual(bank().measures.map((m) => m.reported.at(-1)), [76, 38, 21.375, 28.125]);
  });
  it('measures growth since a merger, not across it, and says so', () => {
    const mergers = [{ on: '2023-07-01', name: 'the merger with Other Ltd in July 2023' }];
    // From 850 in March 2024, the first year end with both: (1000 / 850)^(1/2) - 1.
    const { now } = bank({ mergers }).assumptions.find((a) => a.key === 'loanGrowth')!;
    assert.equal(now.value, 8.47);
    assert.equal(now.since, 'Growth is measured over the last 2 years only, since the merger with Other Ltd in July 2023.');
    // Sales of the year to March 2024 hold only nine months of it, so they count from the year after.
    assert.match(assumption(run({ mergers }), 'revenueGrowth').now.since!, /over the last year only/);
    // Merged within the last year: there is nothing like for like yet.
    const late = bank({ mergers: [{ on: '2025-10-01', name: 'the merger' }] }).assumptions.find((a) => a.key === 'loanGrowth')!.now;
    assert.deepEqual([late.value, /no full year since the merger/.test(late.reason!)], [null, true]);
  });
  it('needs loans for two years', () => {
    const r = bank({ years: BANK.slice(0, 1) });
    assert.match(measure(r, 'netProfit').why.now!, /loans for the last two years/);
  });
});

it('never speaks of a share price, a value or advice', () => {
  const text = JSON.stringify([run(), run({ entityType: 'BANK', years: BANK })]).toLowerCase();
  for (const word of ['share price', 'fair value', 'upside', 'target', 'undervalued', 'buy', 'sell', 'worth', 'expected', 'will be']) assert.ok(!new RegExp(`\\b${word}\\b`).test(text), word);
});
