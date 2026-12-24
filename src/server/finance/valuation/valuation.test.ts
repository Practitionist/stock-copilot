import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DcfInput } from '../../../contracts/services.ts';
import { dcf } from './dcf.ts';
import { median, ownHistoryPosition, peerPosition, percentileRank } from './position.ts';

const base: DcfInput = { fcf: 100, netDebt: 200, shares: 10, growthPct: 10, years: 2, terminalGrowthPct: 4, discountRatePct: 12 };
const value = (i: DcfInput) => { const r = dcf(i); if ('error' in r) throw new Error(r.error); return r; };

describe('dcf', () => {
  it('matches a two-year example worked by hand', () => {
    // 110/1.12 = 98.214286; 121/1.2544 = 96.460459
    // terminal 121 x 1.04 / 0.08 = 1573, discounted 1573/1.2544 = 1253.985969
    // total 1448.660714; less debt 200 = 1248.660714; / 10 shares = 124.87
    assert.equal(value(base).valuePerShare, 124.87);
  });
  it('reduces to the Gordon growth formula when growth never changes', () => {
    // Gordon (1959): V = FCF x (1 + g) / (r - g) = 100 x 1.05 / 0.05 = 2100, whatever the horizon
    for (const years of [1, 7, 30]) assert.equal(value({ ...base, netDebt: 0, growthPct: 5, terminalGrowthPct: 5, discountRatePct: 10, years }).valuePerShare, 210);
  });
  it('returns a 5 x 5 grid around the base case that moves the right way', () => {
    const { sensitivity, valuePerShare } = value(base);
    assert.equal(sensitivity.length, 25);
    assert.equal(sensitivity.find((c) => c.growthPct === 10 && c.discountRatePct === 12)?.valuePerShare, valuePerShare);
    const at = (g: number, r: number) => sensitivity.find((c) => c.growthPct === g && c.discountRatePct === r)?.valuePerShare ?? NaN;
    assert.ok(at(12, 12) > at(10, 12) && at(10, 13) < at(10, 12));
  });
  it('leaves out grid cells that break a limit', () => {
    const { sensitivity } = value({ ...base, discountRatePct: 6 }); // 4% breaks the gap, 5% is allowed
    assert.deepEqual([...new Set(sensitivity.map((c) => c.discountRatePct))], [5, 6, 7, 8]);
    assert.ok(sensitivity.every((c) => Number.isFinite(c.valuePerShare)));
  });
  it('shows a negative value rather than hiding it when debt exceeds the cash flows', () => assert.ok(value({ ...base, netDebt: 1e4 }).valuePerShare < 0));
  const bad: [string, Partial<DcfInput>][] = [
    ['rate equal to long-run growth', { discountRatePct: 4 }], ['rate below long-run growth', { discountRatePct: 3 }], ['rate too close to it', { discountRatePct: 4.5 }],
    ['negative cash flow', { fcf: -1 }], ['no shares', { shares: 0 }], ['part years', { years: 2.5 }], ['31 years', { years: 31 }], ['growth of 500%', { growthPct: 500 }],
    ['long-run growth of 15%', { terminalGrowthPct: 15, discountRatePct: 20 }], ['NaN', { netDebt: NaN }], ['Infinity', { fcf: Infinity }], ['overflow', { fcf: 1e308 }],
  ];
  for (const [name, over] of bad) it(`rejects ${name}`, () => assert.ok('error' in dcf({ ...base, ...over })));
});

describe('position in a range', () => {
  it('ranks with ties counted as half', () => {
    assert.equal(percentileRank(3, [1, 2, 3, 4, 5]), 50); // (2 + 0.5) / 5
    assert.equal(percentileRank(9, [1, 2, 3, 4, 5]), 100);
    assert.equal(percentileRank(0, [1, 2, 3, 4, 5]), 0);
  });
  it('needs five usable observations', () => {
    assert.equal(percentileRank(3, [1, 2, 3, 4]), null);
    assert.equal(ownHistoryPosition('P/E', 3, [1, 2, 3, 4, null]), null);
    assert.equal(percentileRank(NaN, [1, 2, 3, 4, 5]), null);
  });
  it('takes the middle value of odd and even samples', () => assert.deepEqual([median([3, 1, 2]), median([4, 1, 2, 3]), median([])], [2, 2.5, null]));
  it('describes the place without a verdict', () => {
    const p = ownHistoryPosition('P/E', 28, [10, 15, 20, 25, 30]);
    assert.equal(p?.description, 'P/E of 28 is in the top quarter of its own 5 past readings (10 to 30, middle value 20).');
    for (const v of [5, 10, 14, 20, 24, 30, 99]) {
      const text = peerPosition('P/B', v, [10, 15, 20, 25, 30])?.description ?? '';
      assert.match(text, /5 peers/);
      assert.doesNotMatch(text, /cheap|expensive|value[ds]\b|attractive|rich|good|bad/i);
    }
  });
});
