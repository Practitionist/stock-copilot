import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatByUnit, formatDate, formatDateTime, formatInr, formatMinor, formatPercent, formatPeriod, formatRatio, formatUsd, NOT_AVAILABLE, formatMetric } from './format.ts';

test('INR uses Indian grouping and lakh/crore words', () => {
  assert.equal(formatInr(1234567), '₹12,34,567');
  assert.equal(formatInr(1234567, { compact: true }), '₹12.35 lakh');
  assert.equal(formatInr(1_23_456_70_00_000, { compact: true }), '₹1,23,456.7 crore');
  assert.equal(formatInr(99_999, { compact: true }), '₹99,999');
  assert.equal(formatInr(1432.5), '₹1,432.50');
  assert.equal(formatInr(-2_50_00_000, { compact: true }), '\u2212₹2.5 crore');
});
test('USD uses thousands and million/billion', () => {
  assert.equal(formatUsd(1234567), '$1,234,567');
  assert.equal(formatUsd(3_450_000_000, { compact: true }), '$3.45 billion');
});
test('minor units', () => assert.equal(formatMinor(299900, 'INR'), '₹2,999'));
test('percent carries a sign word and never shows -0', () => {
  assert.equal(formatPercent(23.44), '23.4%');
  assert.equal(formatPercent(4, { signed: true }), '+4.0%');
  assert.equal(formatPercent(-4, { signed: true }), '\u22124.0%');
  assert.equal(formatPercent(-0.01, { signed: true }), '0.0%');
});
test('missing values are never a number', () => {
  for (const v of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(formatInr(v), NOT_AVAILABLE);
    assert.equal(formatPercent(v), NOT_AVAILABLE);
    assert.equal(formatRatio(v), NOT_AVAILABLE);
  }
});
test('units', () => {
  assert.equal(formatRatio(1.8), '1.80×');
  assert.equal(formatByUnit(45.2, 'days'), '45 days');
  assert.equal(formatByUnit(-2.1, 'score'), '\u22122.1');
});
test('dates are fixed to India time whatever the machine timezone is', () => {
  assert.equal(formatDate('2026-03-31'), '31 Mar 2026');
  assert.equal(formatDate('2026-09-30T20:00:00Z'), '1 Oct 2026');
  assert.equal(formatDateTime('2026-12-24T10:00:00Z'), '24 Dec 2026, 3:30 pm IST');
  assert.equal(formatDateTime('2026-12-23T18:30:00Z'), '24 Dec 2026, 12:00 am IST');
  assert.equal(formatPeriod('2026-09-30'), 'Sep 2026');
  assert.equal(formatDate('nonsense'), NOT_AVAILABLE);
});
test('a metric is formatted in its own currency, or not at all', () => {
  assert.equal(formatMetric({ value: 19_277_000_000, currency: 'USD' }, 'currency'), '$19.28 billion');
  assert.equal(formatMetric({ value: 8_908_840_000_000, currency: 'INR' }, 'currency'), '₹8,90,884 crore');
  for (const currency of ['EUR', null]) assert.equal(formatMetric({ value: 5, currency }, 'currency'), 'Not available');
  assert.equal(formatMetric({ value: 12, currency: null }, 'percent'), '12.0%');
});
