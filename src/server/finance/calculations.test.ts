import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculate, calculations } from './calculations.ts';

const examples: [string, Record<string, number>, number][] = [
  ['growth_pct', { start: 80, end: 100 }, 25],
  ['cagr_pct', { start: 100, end: 121, years: 2 }, 10],
  ['percentage_point_change', { startPct: 2.1, endPct: 2.4 }, 0.3],
  ['ratio', { numerator: 3, denominator: 4 }, 0.75],
  ['percentage_share', { part: 45, whole: 180 }, 25],
  ['difference', { value: 0.3, subtract: 0.1 }, 0.2],
  ['sum', { first: 0.1, second: 0.2 }, 0.3],
  ['average', { first: 10, second: 15 }, 12.5],
  ['per_share', { amount: 500, shares: 200 }, 2.5],
  ['days_outstanding', { balance: 200, yearlyAmount: 1460 }, 50], // 365 x 200 / 1460
  ['cash_cycle_days', { receivableDays: 40, inventoryDays: 60, payableDays: 30 }, 70],
  ['convert_currency', { amount: 100, rate: 95.5 }, 9550],
  ['to_lakh', { amount: 12_34_567 }, 12.34567],
  ['to_crore', { amount: 45_60_00_000 }, 45.6],
  ['to_million', { amount: 2_500_000 }, 2.5],
  ['from_crore', { amount: 1.5 }, 1_50_00_000],
];

describe('calculate', () => {
  for (const [name, args, expected] of examples) it(`${name} = ${expected}`, () => assert.equal(calculate(name, args)?.value, expected));
  it('has an example for every calculation, with its arguments', () => {
    assert.deepEqual(calculations.map((c) => c.name).sort(), examples.map(([n]) => n).sort());
    for (const c of calculations) assert.deepEqual(Object.keys(examples.find(([n]) => n === c.name)?.[1] ?? {}), c.args);
  });
  it('returns null for a missing or unusable argument, whichever it is', () => {
    for (const [name, args] of examples) {
      for (const key of Object.keys(args)) {
        for (const bad of [undefined, NaN, Infinity]) assert.equal(calculate(name, { ...args, [key]: bad as number }), null, `${name}.${key}`);
      }
    }
  });
  it('returns null when the answer is undefined', () => {
    assert.equal(calculate('ratio', { numerator: 1, denominator: 0 }), null);
    assert.equal(calculate('growth_pct', { start: 0, end: 5 }), null);
    assert.equal(calculate('growth_pct', { start: -5, end: 5 }), null);
    assert.equal(calculate('cagr_pct', { start: -1, end: 5, years: 3 }), null);
    assert.equal(calculate('per_share', { amount: 1, shares: 0 }), null);
    assert.equal(calculate('convert_currency', { amount: 1e300, rate: 1e300 }), null);
  });
  it('does not resolve unknown or inherited names', () => {
    for (const name of ['nope', 'constructor', '__proto__', 'toString']) assert.equal(calculate(name, {}), null);
  });
});
