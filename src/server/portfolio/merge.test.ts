import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { investedByCurrency, lotsByCompany, merged, suggestMode, together } from './merge.ts';

const lot = (quantity: number, avgCost: number) => ({ quantity, avgCost });
describe('adding to what is held', () => {
  it('adds quantities at the weighted average cost, or replaces', () => {
    assert.deepEqual(together(lot(10, 3000), lot(30, 3400)), lot(40, 3300));
    assert.deepEqual([merged(lot(10, 100), lot(5, 130), 'add'), merged(lot(10, 100), lot(5, 130), 'replace')], [lot(15, 110), lot(5, 130)]);
    assert.deepEqual([...lotsByCompany([{ id: 'A', lot: lot(1, 10) }, { id: 'A', lot: lot(3, 20) }, { id: 'B', lot: lot(1, 0) }])], [['A', lot(4, 17.5)], ['B', lot(1, 0)]]);
  });
  it('suggests replacing for the same file or a newer one, adding for another broker, and nothing when nothing overlaps', () => {
    const held = { A: lot(10, 100), B: lot(5, 50.123456), C: lot(1, 7) };
    const of = (...lines: [string, number, number][]) => suggestMode(new Map(lines.map(([id, q, c]) => [id, lot(q, c)])), held);
    const same = of(['A', 10, 100], ['B', 5, 50.12]);
    assert.deepEqual([same?.mode, /same file/.test(same!.why)], ['replace', true]);
    const newer = of(['A', 25, 100], ['B', 9, 61], ['D', 1, 1]);
    assert.deepEqual([newer?.mode, /newer file from the same broker/.test(newer!.why)], ['replace', true]);
    assert.equal(of(['A', 10, 90], ['B', 5, 48])?.mode, 'add');
    assert.equal(of(['D', 1, 1]), null);
  });
  it('totals what was paid by currency and says how many costs are unknown', () => {
    const h = (quantity: number, avgCost: number, currency: 'INR' | 'USD') => ({ quantity, avgCost, instrument: { currency } });
    assert.deepEqual(investedByCurrency([h(2, 100, 'INR'), h(1, 50, 'USD'), h(9, 0, 'INR')]), { totals: [{ currency: 'INR', amount: 200 }, { currency: 'USD', amount: 50 }], withoutCost: 1 });
    assert.deepEqual(investedByCurrency([]), { totals: [], withoutCost: 0 });
  });
});
