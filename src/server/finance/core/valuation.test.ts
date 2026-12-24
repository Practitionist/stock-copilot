import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deriveValuationAtPrice, snapshotEps } from './valuation.ts';

const snapshot = {
  price: 100,
  peRatio: 20, // EPS = 5
  pbRatio: 4, // BVPS = 25
  pegRatio: 1.25, // EPS growth = 16
  fundamentalsAsOf: '2026-10-11',
};

describe('valuation at the delayed price', () => {
  it('derives P/E as price / snapshot EPS, with EPS = snapshotPrice / snapshotPE', () => {
    assert.equal(snapshotEps(snapshot), 5);
    const v = deriveValuationAtPrice(snapshot, 110);
    assert.equal(v.peRatio, 22); // 110 / 5
    assert.equal(v.pbRatio, 4.4); // 110 / 25
    assert.equal(v.pegRatio, 1.38); // 22 / 16 = 1.375
    assert.equal(v.basis.peRatio.method, 'derived-from-delayed-price');
    assert.equal(
      v.basis.peRatio.label,
      'derived: delayed price ÷ snapshot EPS (snapshot as of 2026-10-11)'
    );
  });

  it('does not clamp: a price 3x the snapshot gives 3x the P/E (old code kept the snapshot ratio)', () => {
    const v = deriveValuationAtPrice(snapshot, 300);
    assert.equal(v.peRatio, 60);
    assert.equal(v.pbRatio, 12);
    const low = deriveValuationAtPrice(snapshot, 10);
    assert.equal(low.peRatio, 2);
  });

  it('keeps the snapshot ratio, labelled, when there is no quote', () => {
    const v = deriveValuationAtPrice(snapshot, null);
    assert.equal(v.peRatio, 20);
    assert.equal(v.pegRatio, 1.25);
    assert.equal(v.basis.peRatio.method, 'snapshot');
    assert.equal(v.basis.peRatio.label, 'snapshot as of 2026-10-11');
  });

  it('keeps the snapshot ratio when the per-share input cannot be recovered', () => {
    const v = deriveValuationAtPrice({ ...snapshot, peRatio: 0, pegRatio: 0 }, 120);
    assert.equal(v.peRatio, 0);
    assert.equal(v.basis.peRatio.method, 'snapshot');
    assert.equal(v.basis.pegRatio.method, 'snapshot');
    assert.equal(v.basis.pbRatio.method, 'derived-from-delayed-price');
    assert.equal(v.pbRatio, 4.8);
  });
});
