import assert from 'node:assert/strict';
import { it } from 'node:test';
import { listFileRows, mergeRows, smallListRows } from './company-rows.ts';

it('the list in the repository has 42 companies, each once, and a public SEC number for every US one', () => {
  const rows = smallListRows();
  assert.deepEqual([rows.length, new Set(rows.map((r) => r.id)).size, rows.filter((r) => r.country === 'IN').length], [42, 42, 34]);
  for (const r of rows) assert.equal(r.country === 'US', /^\d{10}$/.test(r.cik ?? ''), r.id);
});
it('a private list adds companies and wins where both have one', () => {
  const file = JSON.stringify({ rows: [['INFY', 'Infosys Ltd (list)', 'INE000A00000', 'EQ', 'NSE', 'IN'], ['EXAMPLE', 'Example', '500001', 'EQ', 'BSE', 'IN'], ['EXUS', 'Example US', 'CIK:0000000001', 'EQ', 'NYSE', 'US']] });
  const rows = new Map(mergeRows(smallListRows(), listFileRows(file)).map((r) => [r.id, r]));
  assert.equal(rows.size, 44);
  assert.deepEqual([rows.get('NSE:INFY')!.name, rows.get('NSE:INFY')!.isin], ['Infosys Ltd (list)', 'INE000A00000']);
  assert.deepEqual([rows.get('BSE:EXAMPLE')!.isin, rows.get('BSE:EXAMPLE')!.phase, rows.get('NYSE:EXUS')!.cik], [null, 3, '0000000001']);
});
it('a file of another shape is refused', () => {
  assert.throws(() => listFileRows('<html>'), /not valid JSON/);
  assert.throws(() => listFileRows('{"rows":[["A"]]}'), /expected columns/);
});
