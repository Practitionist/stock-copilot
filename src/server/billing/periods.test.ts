import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addMonths, calendarMonth, paidMonth } from './periods.ts';

const d = (s: string) => new Date(s);
describe('billing periods', () => {
  it('clamps to the end of a shorter month without drifting', () => {
    assert.equal(addMonths(d('2027-01-31T10:00:00Z'), 1).toISOString(), '2027-02-28T10:00:00.000Z');
    assert.equal(addMonths(d('2028-01-31T10:00:00Z'), 1).toISOString(), '2028-02-29T10:00:00.000Z');
    assert.equal(addMonths(d('2027-01-31T10:00:00Z'), 2).toISOString(), '2027-03-31T10:00:00.000Z');
    assert.equal(addMonths(d('2026-12-15T00:00:00Z'), 12).toISOString(), '2027-12-15T00:00:00.000Z');
  });
  it('turns the free month over at midnight in India', () => {
    assert.equal(calendarMonth(d('2026-12-31T18:29:59Z')).key, '2026-12');
    const jan = calendarMonth(d('2026-12-31T18:30:00Z'));
    assert.deepEqual([jan.key, jan.start.toISOString(), jan.end.toISOString()], ['2027-01', '2026-12-31T18:30:00.000Z', '2027-01-31T18:30:00.000Z']);
  });
  it('splits a paid year into twelve touching months that stay inside it', () => {
    const period = { start: d('2026-08-31T05:00:00Z'), end: d('2027-08-31T05:00:00Z') };
    let at = period.start;
    let months = 0;
    while (at < period.end) { const m = paidMonth(period, at)!; assert.equal(m.start.getTime(), at.getTime()); at = m.end; months += 1; }
    assert.equal(months, 12);
    assert.equal(at.getTime(), period.end.getTime());
    assert.equal(paidMonth(period, period.end), null);
  });
});
