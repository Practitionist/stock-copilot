import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MetricPoint } from '../../contracts/company.ts';
import { dueDateFor, mayHoldGuidance, periodSpan, resolvePromise } from './rules.ts';

const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
const point = (key: string, periodEnd: string, value: number, currency: string | null = key === 'revenue' ? 'INR' : null): MetricPoint => ({ key, periodType: 'ANNUAL', periodEnd, value, currency, status: 'OK', reason: null, formulaVersion: 'x@1', provenance: null });
const promise = { span: 'ANNUAL' as const, metricKey: 'operating_margin', targetLow: 18, targetHigh: 20, dueDate: new Date('2026-03-31') };
const today = new Date('2026-06-01');

describe('guidance rules', () => {
  it('works out due dates for Indian fiscal periods', () => {
    assert.equal(iso(dueDateFor('FY27', 'IN')), '2027-03-31');
    assert.equal(iso(dueDateFor('FY2026-27', 'IN')), '2027-03-31');
    assert.equal(iso(dueDateFor('Q2 FY27', 'IN')), '2026-09-30');
    assert.equal(iso(dueDateFor('Q3 FY27', 'IN')), '2026-12-31');
    assert.equal(iso(dueDateFor('Q4 FY27', 'IN')), '2027-03-31');
    assert.equal(iso(dueDateFor('by December 2026', 'IN')), '2026-12-31');
    assert.equal(dueDateFor('FY27', 'US'), null);
    assert.equal(dueDateFor('in the medium term', 'IN'), null);
  });
  it('marks promises met or missed only against the same period', () => {
    assert.equal(resolvePromise(promise, [point('operating_margin', '2026-03-31', 18.4)], today, 'INR').status, 'MET');
    assert.equal(resolvePromise(promise, [point('operating_margin', '2026-03-31', 25)], today, 'INR').status, 'MET');
    assert.equal(resolvePromise(promise, [point('operating_margin', '2026-03-31', 16.2)], today, 'INR').status, 'MISSED');
    assert.equal(resolvePromise(promise, [point('operating_margin', '2025-03-31', 19)], today, 'INR').status, 'OPEN');
    assert.equal(resolvePromise(promise, [], new Date('2026-12-01'), 'INR').status, 'UNVERIFIABLE');
    assert.equal(resolvePromise({ ...promise, metricKey: 'debt_to_equity', targetLow: null, targetHigh: 0.5 }, [point('debt_to_equity', '2026-03-31', 0.6)], today, 'INR').status, 'MISSED');
  });
  it('stays open before the date and is honest when it cannot be checked', () => {
    assert.equal(resolvePromise(promise, [], new Date('2026-01-01'), 'INR').status, 'OPEN');
    assert.equal(resolvePromise({ ...promise, metricKey: null }, [], today, 'INR').status, 'UNVERIFIABLE');
    assert.equal(resolvePromise({ ...promise, dueDate: null }, [], today, 'INR').status, 'UNVERIFIABLE');
  });
  it('never compares a quarter with a full year that ends on the same day', () => {
    const quote = 'We expect revenue for the quarter ending March 31, 2026 of ₹1,200 crore to ₹1,300 crore.';
    const span = periodSpan('March 31, 2026', quote);
    assert.equal(span, 'QUARTER');
    const p = { metricKey: 'revenue', targetLow: 1.2e10, targetHigh: 1.3e10, dueDate: dueDateFor('March 31, 2026', 'IN'), span };
    assert.equal(resolvePromise(p, [point('revenue', '2026-03-31', 5.2e10)], today, 'INR').status, 'OPEN');
    assert.equal(resolvePromise(p, [{ ...point('revenue', '2026-03-31', 1.25e10), periodType: 'QUARTER' }], today, 'INR').status, 'MET');
  });
  it('shows an amount in the currency reported, and never compares two currencies', () => {
    const p = { ...promise, metricKey: 'revenue', targetLow: 1.9e10, targetHigh: 1.9e10 };
    const met = resolvePromise(p, [point('revenue', '2026-03-31', 2e10, 'USD')], today, 'USD');
    assert.equal(met.status, 'MET');
    assert.match(met.explanation, /was \$20 billion .* said \$19 billion/);
    assert.notEqual(resolvePromise(p, [point('revenue', '2026-03-31', 2e10, 'USD')], today, 'INR').status, 'MET');
  });
  it('recognises how long a period is, and says when it cannot tell', () => {
    const rows: [string, string, string][] = [
      ['quarter ending December 31, 2026', 'Revenue for the quarter ending December 31, 2026 will be $65 billion.', 'QUARTER'], ['three months to June 2026', 'We expect growth in the three months to June 2026.', 'QUARTER'], ['Q2 FY27', 'We aim for 20% in Q2 FY27.', 'QUARTER'],
      ['third quarter of fiscal 2026', 'We expect revenue of $5 billion in the third quarter of fiscal 2026.', 'QUARTER'], ['FY27', 'We expect margins of 20% in Q2 FY27.', 'QUARTER'], ['H1 FY27', 'Growth of 15% in H1 FY27.', 'HALF_YEAR'], ['half year ending September 2026', 'For the half year ending September 2026.', 'HALF_YEAR'],
      ['nine months of FY27', 'Growth in the first nine months of FY27.', 'NINE_MONTHS'], ['FY27', 'We expect ROCE of 20% in FY27.', 'ANNUAL'], ['year ending March 2027', 'For the year ending March 2027 we expect 20%.', 'ANNUAL'],
      ['March 2027', 'We will reach 20% by March 2027.', 'UNCLEAR'], ['FY27', 'We expect 5% growth in the first quarter, helped by a new plant that opens next summer, and 20% margins for FY27.', 'UNCLEAR'],
    ];
    for (const [period, quote, expected] of rows) assert.equal(periodSpan(period, quote), expected, quote);
    for (const span of ['HALF_YEAR', 'NINE_MONTHS', 'UNCLEAR'] as const) assert.equal(resolvePromise({ ...promise, span }, [point('operating_margin', '2026-03-31', 19)], today, 'INR').status, 'UNVERIFIABLE');
    assert.equal(iso(dueDateFor('third quarter of fiscal 2026', 'IN')), '2025-12-31');
    assert.equal(dueDateFor('third quarter of fiscal 2026', 'US'), null);
  });
  it('spots forward-looking sentences', () => { assert.ok(mayHoldGuidance('We expect capex of ₹300 crore in FY27.')); assert.ok(!mayHoldGuidance('Revenue was flat last year.')); });
});
