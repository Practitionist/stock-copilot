import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ImportPreview, InstrumentRef } from '../../contracts/index.ts';
import { chosenId, lotsOf } from './choices.ts';

const company = (id: string): InstrumentRef => ({ id, exchange: id.split(':')[0], symbol: id.split(':')[1], name: id, country: 'IN', currency: 'INR', entityType: 'GENERAL', sector: null, coverage: false });
const row = (line: number, over: Partial<ImportPreview['rows'][number]>): ImportPreview['rows'][number] => ({ line, rawSymbol: 'X', match: null, candidates: [], quantity: 2, avgCost: 10, error: null, ...over });
const rows = [
  row(2, { match: company('NSE:TITAN') }), row(3, { match: company('NSE:TITAN'), quantity: 6, avgCost: 20 }),
  row(4, { candidates: [company('NSE:HAL'), company('NYSE:HAL')], error: 'More than one' }), row(5, { match: company('NSE:TCS'), quantity: null, error: 'Missing' }), row(6, { error: 'Unknown' }),
];

describe('import choices', () => {
  it('saves only matched lines until a choice is made, and adds up several lots', () => assert.deepEqual([...lotsOf(rows, {})], [['NSE:TITAN', { quantity: 8, avgCost: 17.5 }]]));
  it('accepts a choice only from that line’s own candidates', () => {
    assert.equal(chosenId(rows[2], { 4: 'NYSE:HAL' }), 'NYSE:HAL');
    assert.equal(chosenId(rows[2], { 4: 'NSE:TITAN' }), null);
    assert.equal(chosenId(rows[3], { 5: 'NSE:TCS' }), null);
  });
});
