import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { HoldingView, PortfolioView } from '../../contracts/portfolio.ts';
import { byCompany, bySector, holdingMaps } from './spread.ts';

const holding = (id: string, currency: 'INR' | 'USD', over: Partial<HoldingView> = {}): HoldingView => ({
  id, instrument: { id, exchange: 'X', symbol: id, name: id, country: currency === 'INR' ? 'IN' : 'US', currency, entityType: 'GENERAL', sector: id === 'A' ? 'Banks' : 'Tech', coverage: true },
  quantity: 10, avgCost: 100, price: null, value: null, valueBase: null, weightPct: null, gainPct: null, hasThesis: false, thesisStatus: null, ...over,
});
const view = (holdings: HoldingView[]): PortfolioView => ({ id: 'p', name: 'P', baseCurrency: 'INR', totalBase: null, pricedCount: 0, fxAsOf: null, holdings, bySector: [], observations: [], dataGaps: [] });
const priced = (value: number, valueBase: number | null) => ({ price: 1, value, valueBase });

describe('holdings maps', () => {
  it('keeps rupees and dollars apart, by cost, when there are no prices', () => {
    const maps = holdingMaps(view([holding('A', 'INR'), holding('B', 'USD', { avgCost: 5 }), holding('C', 'USD', { avgCost: 0 })]));
    assert.deepEqual(maps.map((m) => [m.currency, m.basis, m.total]), [['INR', 'cost', 1000], ['USD', 'cost', 50]]);
    assert.deepEqual(maps[1]!.left.map((h) => h.id), ['C']);
  });
  it('draws one map by value when every holding can be converted', () => {
    const [map, ...more] = holdingMaps(view([holding('A', 'INR', priced(300, 300)), holding('B', 'USD', priced(10, 900))]));
    assert.equal(more.length, 0);
    assert.deepEqual([map!.basis, map!.total], ['value', 1200]);
    assert.deepEqual(bySector(map!), [{ name: 'Tech', pct: 75 }, { name: 'Banks', pct: 25 }]);
  });
  it('does not mix value and cost within a currency', () => {
    const maps = holdingMaps(view([holding('A', 'INR', priced(300, 300)), holding('B', 'INR'), holding('C', 'USD', priced(10, null))]));
    assert.deepEqual(maps.map((m) => [m.currency, m.basis]), [['INR', 'cost'], ['USD', 'value']]);
  });
  it('folds the smallest companies into one line', () => {
    const [map] = holdingMaps(view(Array.from({ length: 12 }, (_, i) => holding(`H${i}`, 'INR'))));
    const shares = byCompany(map!);
    assert.equal(shares.length, 9);
    assert.equal(shares.at(-1)!.name, '4 others together');
    assert.ok(Math.abs(shares.reduce((s, x) => s + x.pct, 0) - 100) < 1e-9);
  });
});
