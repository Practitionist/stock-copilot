import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MetricPoint } from '../../contracts/company.ts';
import { currencyInText, evaluateMetricClaim, nextClaimStatus, rollUp } from './check.ts';

/** Newest first. */
const points = (key: string, ...values: (number | null)[]): MetricPoint[] => values.map((value, i) => ({ key, periodType: 'ANNUAL', periodEnd: `${2026 - i}-03-31`, value, currency: null, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', reason: value === null ? 'Not reported.' : null, formulaVersion: `${key}@1`, provenance: null }));
const check = (operator: 'GTE' | 'LTE' | 'GT' | 'LT', threshold: number, key: string, ...values: (number | null)[]) => evaluateMetricClaim({ metricKey: key, operator, threshold }, points(key, ...values));

describe('metric claims', () => {
  it('holds, breaks and weakens near the threshold', () => {
    assert.equal(check('GTE', 20, 'roce', 25).result, 'HOLDS');
    assert.equal(check('GTE', 20, 'roce', 19.9).result, 'BROKEN');
    assert.equal(check('GTE', 20, 'roce', 21).result, 'WEAKENING'); // 5% of 20 = 1
    assert.equal(check('GTE', 20, 'roce', 21.01).result, 'HOLDS');
    assert.equal(check('LTE', 0.5, 'debt_to_equity', 0.46).result, 'WEAKENING'); // floor 0.05
    assert.equal(check('LTE', 0.5, 'debt_to_equity', 0.4).result, 'HOLDS');
    assert.equal(check('LT', 0.5, 'debt_to_equity', 0.5).result, 'BROKEN');
    assert.equal(check('LTE', 0.5, 'debt_to_equity', 0.5).result, 'WEAKENING');
    assert.equal(check('LTE', 0, 'promoter_pledge', 0).result, 'WEAKENING');
  });
  it('weakens after three moves toward the threshold, in either direction', () => {
    assert.equal(check('GTE', 10, 'roce', 20, 22, 24, 26).result, 'WEAKENING');
    assert.equal(check('GTE', 10, 'roce', 20, 22, 24).result, 'HOLDS');
    assert.equal(check('GTE', 10, 'roce', 20, 22, 21, 26).result, 'HOLDS');
    assert.equal(check('LTE', 90, 'receivable_days', 60, 55, 50, 45).result, 'WEAKENING');
    assert.equal(check('LTE', 90, 'receivable_days', 45, 50, 55, 60).result, 'HOLDS');
    assert.equal(check('GTE', 10, 'roce', 20, 22, null, 26).result, 'HOLDS');
  });
  it('never uses an old value when the latest is missing', () => {
    const r = check('GTE', 20, 'roce', null, 30);
    assert.equal(r.result, 'NO_DATA');
    assert.equal(r.observed, null);
    assert.match(r.explanation, /not available for the year to 31 March 2026: not reported\./);
    assert.equal(check('GTE', 20, 'roce').result, 'NO_DATA');
  });
  it('compares amounts only in one currency', () => {
    const money = (currency: string | null, ...values: number[]) => points('revenue', ...values).map((p) => ({ ...p, currency }));
    const claim = { metricKey: 'revenue', operator: 'GTE' as const, threshold: 1e10 };
    assert.match(evaluateMetricClaim(claim, money('USD', 2e10)).explanation, /was \$20 billion .* at least \$10 billion/);
    assert.match(evaluateMetricClaim(claim, money('INR', 2e10)).explanation, /was ₹2,000 crore/);
    const wrong = evaluateMetricClaim({ ...claim, text: 'Sales stay above ₹1,000 crore' }, money('USD', 2e10));
    assert.deepEqual([wrong.result, wrong.observed], ['NO_DATA', null]);
    assert.equal(evaluateMetricClaim({ ...claim, text: 'Sales stay above $10 billion' }, money('USD', 2e10)).result, 'HOLDS');
    assert.equal(evaluateMetricClaim(claim, money(null, 2e10)).result, 'NO_DATA');
    // Four falling readings are a trend only in one currency.
    const falling = money('USD', 2e10, 3e10, 4e10, 5e10);
    assert.equal(evaluateMetricClaim(claim, falling).result, 'WEAKENING');
    assert.equal(evaluateMetricClaim(claim, falling.map((p, i) => (i === 3 ? { ...p, currency: 'INR' } : p))).result, 'HOLDS');
  });
  it('reads the currency a sentence names', () => {
    assert.deepEqual(['above ₹500', 'above 500 crore', '500cr', 'Rs 500', 'US$5 billion', 'five dollars', 'no currency', '₹500 or $6', 'across the board'].map(currencyInText), ['INR', 'INR', 'INR', 'INR', 'USD', 'USD', null, null, null]);
  });
  it('explains itself with the numbers', () => assert.equal(check('GTE', 20, 'roce', 18.4).explanation, 'ROCE was 18.4% in the year to 31 March 2026. You expected at least 20%.'));
});
describe('status', () => {
  it('rolls up to the worst reason', () => {
    assert.equal(rollUp(['HOLDS', 'WEAKENING', 'BROKEN']), 'BROKEN');
    assert.equal(rollUp(['HOLDS', 'WEAKENING']), 'WATCH');
    assert.equal(rollUp(['HOLDS', 'NO_DATA']), 'INTACT');
    assert.equal(rollUp(['NO_DATA', 'UNCHECKED']), 'DRAFT');
  });
  it('does not let missing data clear a broken reason', () => {
    assert.equal(nextClaimStatus('BROKEN', 'NO_DATA'), 'BROKEN');
    assert.equal(nextClaimStatus('UNCHECKED', 'NO_DATA'), 'NO_DATA');
    assert.equal(nextClaimStatus('BROKEN', 'HOLDS'), 'HOLDS');
  });
});
