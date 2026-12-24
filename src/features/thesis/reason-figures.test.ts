import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { holds } from '../../components/charts/geometry/scale.ts';
import type { MetricPoint } from '../../contracts/company.ts';
import type { MetricUnit } from '../../contracts/metrics.ts';
import type { Measure } from './measures.ts';
import { comparable, farAway, fits, heldTitle, marksInWords, reasonFigures, reasonTable, resultsOver, toLimit } from './reason-figures.ts';

/** Values oldest first, ending in 2026. */
const measure = (key: string, unit: MetricUnit, values: (number | null)[], currency: string | null = null): Measure => ({ key, label: key === 'roce' ? 'ROCE' : 'Revenue', plain: '', unit, group: 'growth',
  points: values.map((value, i): MetricPoint => ({ key, periodType: 'ANNUAL', periodEnd: `${2027 - values.length + i}-03-31`, value, currency, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', reason: value === null ? 'Not filed.' : null, formulaVersion: 'v', provenance: null })).reverse() });

describe('a reason over the years', () => {
  it('applies the check’s own rule to each year with only what was known by then', () => {
    const m = measure('roce', 'percent', [30, 28, 26, 24, 20.5, 19, null]);
    const f = reasonFigures(m, 'ANNUAL')!;
    // 24 is well above 20, but it is the third fall in a row; 20.5 is close; 19 breaks; a gap is a gap.
    assert.deepEqual(resultsOver(m, 'ANNUAL', 'GTE', 20, f.periods), ['HOLDS', 'HOLDS', 'HOLDS', 'WEAKENING', 'WEAKENING', 'BROKEN', 'NO_DATA']);
  });
  it('keeps the difference between "at or above" and "above", on the chart as in the check', () => {
    const m = measure('roce', 'percent', [10, 20]);
    const { periods } = reasonFigures(m, 'ANNUAL')!;
    for (const [op, last] of [['GTE', 'WEAKENING'], ['GT', 'BROKEN'], ['LTE', 'WEAKENING'], ['LT', 'BROKEN']] as const) {
      assert.equal(resultsOver(m, 'ANNUAL', op, 20, periods)[1], last, op);
      assert.equal(holds(20, toLimit(op, 20)), last !== 'BROKEN', op);
    }
  });
  it('keeps the place of a missing year', () => {
    const m = measure('roce', 'percent', [10, 20, 30]);
    m.points.splice(1, 1);
    const f = reasonFigures(m, 'ANNUAL')!;
    assert.deepEqual(resultsOver(m, 'ANNUAL', 'GTE', 5, f.periods), ['HOLDS', 'NO_DATA', 'HOLDS']);
    assert.equal(reasonTable('t', f, ['HOLDS', 'NO_DATA', 'HOLDS']).rows[1].cells[1].text, 'No figure');
  });
  it('compares an amount only in the currency the company reports in', () => {
    const f = reasonFigures(measure('revenue', 'currency', [1e10, 2e10], 'USD'), 'ANNUAL')!;
    assert.equal(f.currency, 'USD');
    assert.deepEqual([comparable(f, 'Revenue stays above ₹100 crore'), comparable(f, 'Revenue stays above $1 billion'), comparable(f, 'It keeps growing')], [false, true, true]);
  });
  it('draws nothing from one figure, and has a usable scale when they are all the same', () => {
    assert.equal(reasonFigures(measure('roce', 'percent', [10]), 'ANNUAL'), null);
    const { range } = reasonFigures(measure('roce', 'percent', [0, 0, 0]), 'ANNUAL')!;
    assert.ok(range.max > range.min && range.step > 0);
  });
  it('says a far limit in words instead of flattening the line', () => {
    const f = reasonFigures(measure('roce', 'percent', [20, 24, 26]), 'ANNUAL')!;
    assert.deepEqual([fits(f, 15), fits(f, -900), fits(f, 1e6)], [true, false, false]);
    assert.match(farAway(f, 'GTE', -900), /far below every figure/);
    assert.match(farAway(f, 'GTE', 1e6), /far above every figure/);
  });
  it('says the marks in words', () => {
    const p = ['2023', '2024', '2025', '2026'].map((short) => ({ short, label: short }));
    assert.equal(marksInWords(p, ['HOLDS', 'HOLDS', 'WEAKENING', 'BROKEN']), '2023 to 2024 held, 2025 held but was close or getting closer, 2026 broken');
    assert.equal(heldTitle(['HOLDS', 'WEAKENING', 'BROKEN', 'NO_DATA'], 'ANNUAL'), 'Held in 2 of the 3 years we can check');
    assert.equal(heldTitle(['HOLDS'], 'ANNUAL', true), 'Would have held in the one year we can check');
    assert.equal(heldTitle(['BROKEN', 'BROKEN'], 'QUARTER'), 'Did not hold in any of the 2 quarters we can check');
  });
});
