import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planExtras, planLimits } from './plan-lines.ts';

const plan = (id: 'free' | 'plus' | 'pro', deepPerMonth: number, thesisLimit = 15) => ({ id, quickPerMonth: 1000, deepPerMonth, thesisLimit });
const deep = (p: ReturnType<typeof plan>) => planLimits(p).find((l) => l.label === 'Full reports')!;

describe('what a plan says it includes', () => {
  it('offers the free plan its one trial memo instead of "0 full reports"', () => assert.deepEqual([deep(plan('free', 0)).value, deep(plan('free', 0)).line], ['1 to try', '1 full report to try']));
  it('gives paid plans their real number and nothing that contradicts it', () => assert.deepEqual([deep(plan('plus', 3)).value, deep(plan('pro', 12)).line], ['3 a month', '12 full reports a month']));
  it('uses the right plural', () => assert.deepEqual(planLimits(plan('plus', 1, 1)).map((l) => l.line), ['1,000 quick answers a month', '1 full report a month', '1 tracked thesis']));
  it('drops stored wording that repeats a limit', () => assert.deepEqual(planExtras(['15 quick answers a month', 'One full report to try', '2 tracked theses', 'Company pages and red flags', 4]), ['Company pages and red flags']));
});
