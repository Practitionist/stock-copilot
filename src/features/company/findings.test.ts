import assert from 'node:assert/strict';
import test from 'node:test';
import * as f from './findings.ts';

const years = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `Year to Mar ${2020 + i}`, short: String(2020 + i) }));
const periods = years(3);
const CLAIM = /grown|kept pace|higher|rose|fell/;

test('growth says which grew faster, from the values given', () => {
  assert.equal(f.growth({ revenue: [100, 120, 150], profit: [10, 12, 20], periods }).title, 'Profit has grown faster than sales since 2020');
  assert.equal(f.growth({ revenue: [100, 120, 150], profit: [10, 12, 11], periods }).title, 'Sales have grown faster than profit since 2020');
  assert.equal(f.growth({ revenue: [100, 120, 150], profit: [10, 12, 15], periods }).title, 'Profit has kept pace with sales since 2020');
  assert.equal(f.growth({ revenue: [100, 120, 330], profit: [10, 12, 33.8], periods }).title, 'Profit has kept pace with sales since 2020');
  assert.equal(f.growth({ revenue: [100, 120, 90], profit: [10, 12, 15], periods }).title, 'Sales were higher in 2020');
  assert.equal(f.growth({ revenue: [100, 120, 150], profit: [10, 12, 8], periods }).title, 'Sales have grown since 2020, but profit has not');
});
test('losses never become a percentage', () => {
  assert.match(f.growth({ revenue: [100, 120, 150], profit: [10, 12, -3], periods }).title, /ended in a loss/);
  assert.match(f.growth({ revenue: [100, 120, 150], profit: [-10, 12, 3], periods }).title, /a loss became a profit/);
  assert.match(f.flow({ revenue: 100, profit: -12, currency: 'INR' }).title, /₹12 was lost/);
  assert.equal(f.move([-5, 3], years(2))!.pct, null);
});
test('without the newest figure, a title asks instead of claiming', () => {
  assert.doesNotMatch(f.growth({ revenue: [100, 120, null], profit: [10, 12, null], periods }).title, CLAIM);
  assert.match(f.margins({ name: 'X', margin: [10, 11, null], label: 'Operating margin', periods }).title, /\?$/);
  assert.match(f.debt({ ratio: [null, null, null], periods }).title, /\?$/);
  assert.match(f.badLoans([1, null]).title, /\?$/);
  assert.match(f.deposits({ total: [null, 5, null], lowCost: [], periods }).title, /\?$/);
  assert.match(f.interest({ earned: null, kept: 4, currency: 'INR' }).title, /\?$/);
  assert.match(f.cash({ profit: [1, 2], ocf: [1, 2], unit: 'years' }).title, /\?$/);
});
test('margins and debt say which way they moved', () => {
  assert.equal(f.margins({ name: 'X', margin: [24.3, 21, 21.1], label: 'Operating margin', periods }).title, 'X keeps less of each sale than in 2020');
  assert.equal(f.margins({ name: 'X', margin: [21, 25, 21.5], label: 'Operating margin', periods }).title, 'X keeps about as much of each sale as in 2020');
  assert.match(f.debt({ ratio: [1.8, 1, 0.7], periods }).title, /smaller/);
});
test('cash is compared over every period that has both figures', () => {
  const r = f.cash({ profit: [10, 10, 10, null], ocf: [5, 10, 6, 100], unit: 'years' });
  assert.equal(r.title, 'Most of the profit arrived as cash');
  assert.match(r.detail!, /Over 3 years.*70% /);
});
test('lender findings', () => {
  assert.equal(f.interest({ earned: 3228, kept: 1404, currency: 'INR' }).title, 'The bank kept ₹43 of every ₹100 it earned in interest');
  assert.equal(f.deposits({ total: [100, 200, 344], lowCost: [43.5, 40, 34.8], periods }).title, 'Deposits rose 244% since 2020, but the low-cost share fell');
  assert.match(f.badLoans([1.5, 1.8, 1.2]).detail!, /lowest of the 3 years/);
});
