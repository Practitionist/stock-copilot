import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { screenQuerySchema } from '../../contracts/screener.ts';
import { axesFor, barCap, columnsFor, countKept, lookSchema, PLAIN_LOOK, sectorMiddles, setAside, type ConditionFigures } from './look.ts';
import { hrefForQuery, lookFromParams, queryFromParams } from './url.ts';

const q = (over: object = {}) => screenQuerySchema.parse(over);
const roe = { metricKey: 'roe', operator: 'GTE', value: 15 }, revenue = { metricKey: 'revenue', operator: 'GTE', value: 0 };

describe('the view in the address', () => {
  it('survives the trip, and a plain list adds nothing', () => {
    const look = lookFromParams({ view: 'scatter', x: 'roe', y: 'net_margin', m: ['roa', 'roe'] });
    const p = new URL(hrefForQuery(q({ filters: [roe] }), look), 'http://x').searchParams;
    assert.deepEqual(lookFromParams({ view: p.get('view')!, x: p.get('x')!, y: p.get('y')!, m: p.getAll('m') }), look);
    assert.deepEqual(queryFromParams({ f: p.getAll('f') }).filters, [roe]);
    assert.equal(hrefForQuery(q()), '/screener?run=1');
  });
  it('drops what it cannot read, in the address and in a saved screen', () => {
    assert.deepEqual(lookFromParams({ view: 'pie', x: 'nonsense', m: ['nope', 'roe', 'roe'] }), { view: 'list', measures: ['roe'], x: undefined, y: undefined });
    assert.deepEqual(lookSchema.parse({}), PLAIN_LOOK);
  });
});
describe('which measures are shown', () => {
  it('shows what is filtered on, or measures every company has', () => {
    assert.deepEqual(columnsFor(q({ filters: [roe] }), PLAIN_LOOK), ['roe']);
    assert.deepEqual(columnsFor(q(), PLAIN_LOOK), ['revenue_growth_yoy', 'net_margin', 'roe']);
    assert.deepEqual(columnsFor(q({ filters: [roe] }), { view: 'heatmap', measures: ['roa'] }), ['roe', 'roa']);
  });
  it('never puts rupees and dollars on one scale', () => {
    assert.equal(columnsFor(q({ filters: [revenue] }), { view: 'heatmap', measures: [] }).includes('revenue'), false);
    assert.equal(columnsFor(q({ country: 'IN', filters: [revenue] }), { view: 'heatmap', measures: [] }).includes('revenue'), true);
    const { x, y } = axesFor(q({ filters: [revenue] }), { view: 'scatter', measures: [], x: 'market_cap' });
    assert.deepEqual([x, y], ['revenue_growth_yoy', 'roe']);
  });
  it('never puts one measure on both axes', () => {
    assert.deepEqual(axesFor(q({ filters: [roe] }), { view: 'scatter', measures: [], y: 'roe' }), { x: 'revenue_growth_yoy', y: 'roe' });
    assert.deepEqual(axesFor(q({ filters: [roe] }), { view: 'scatter', measures: [], x: 'roe' }), { x: 'roe', y: 'revenue_growth_yoy' });
  });
});
describe('counting while someone types', () => {
  const figures: ConditionFigures = { companies: [{ id: 'A', country: 'US', sector: 'Tech' }, { id: 'B', country: 'IN', sector: 'Tech' }, { id: 'C', country: 'US', sector: null }], values: { roe: { A: 15, B: 9 }, roa: { A: 3, B: 4, C: 5 }, revenue: { A: 500, B: 500 } }, currencies: { A: 'USD', B: 'USD' } };
  it('uses the exact side of the limit', () => {
    assert.deepEqual(countKept(figures, q(), [{ metricKey: 'roe', operator: 'GTE', value: 15 }]), { kept: 1, of: 3, missing: 1, otherCurrency: 0 });
    assert.equal(countKept(figures, q(), [{ metricKey: 'roe', operator: 'GT', value: 15 }])!.kept, 0);
  });
  it('respects the market and the sectors, and needs every figure', () => {
    assert.deepEqual(countKept(figures, q({ country: 'US', sectors: ['Tech'] }), [{ metricKey: 'roa', operator: 'GTE', value: 0 }]), { kept: 1, of: 1, missing: 0, otherCurrency: 0 });
    assert.deepEqual(countKept(figures, q(), [{ metricKey: 'roe', operator: 'GTE', value: 0 }, { metricKey: 'roa', operator: 'LT', value: 4 }]), { kept: 1, of: 3, missing: 1, otherCurrency: 0 });
    assert.equal(countKept(figures, q(), [{ metricKey: 'nim', operator: 'GTE', value: 0 }]), null);
  });
});
describe('counting amounts', () => {
  const figures: ConditionFigures = { companies: [{ id: 'INFY', country: 'IN', sector: 'Tech' }, { id: 'WIPRO', country: 'IN', sector: 'Tech' }], values: { revenue: { INFY: 19e9, WIPRO: 890e9 } }, currencies: { INFY: 'USD', WIPRO: 'INR' } };
  const above = (value: number) => [{ metricKey: 'revenue', operator: 'GTE' as const, value }];
  it('compares each company in the currency of its accounts, and never calls another currency a missing figure', () => {
    assert.deepEqual(countKept(figures, q({ country: 'IN' }), above(1e9)), { kept: 1, of: 2, missing: 0, otherCurrency: 1 });
    assert.deepEqual(countKept(figures, q({ country: 'IN', currency: 'USD' }), above(1e9)), { kept: 1, of: 2, missing: 0, otherCurrency: 1 });
    assert.deepEqual(countKept(figures, q({ country: 'IN' }), above(0)), { kept: 2, of: 2, missing: 0, otherCurrency: 0 });
  });
});
describe('groups and outliers', () => {
  it('gives a sector a middle only when it has enough companies with the figure', () => {
    const row = (sector: string | null, v: number | null) => ({ sector, values: { roe: v } });
    const m = sectorMiddles([row('Tech', 1), row('Tech', 9), row('Tech', 5), row('Banks', 3), row('Banks', 4), row('Banks', null)], ['roe']);
    assert.deepEqual(m.get('Tech')!.roe, { value: 5, count: 3 });
    assert.equal(m.get('Banks')!.roe, null);
  });
  it('stops the bar scale only when one value would flatten the rest', () => {
    assert.equal(barCap([10, 12, 15, 20]), undefined);
    assert.ok(barCap([10, 12, 15, 20, 900])! < 30);
  });
  it('sets extremes aside on a crowded chart and never on a small one', () => {
    const dots = Array.from({ length: 50 }, (_, i) => ({ id: `${i}`, label: `${i}`, x: i % 10, y: i % 7 }));
    const wild = { id: 'w', label: 'Wild', x: 5000, y: 1 };
    assert.deepEqual(setAside([...dots, wild]).far, [wild]);
    assert.deepEqual(setAside([...dots.slice(0, 5), wild]).far, []);
  });
});
