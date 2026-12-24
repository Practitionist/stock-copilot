import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isAmount, parseFigure } from './numbers.ts';

describe('printed figures', () => {
  for (const [text, value] of [
    ['1,23,456.78', 123456.78], ['12,34,56,789', 123456789], ['1,234,567', 1234567], ['(1,234)', -1234], ['( 1,234.50 )', -1234.5], ['-1,234', -1234], ['−45', -45], ['1,234-', -1234], ['–', 0], ['-', 0], ['Nil', 0], ['0.00', 0],
    ['₹1,234', 1234], ['Rs. 45', 45], ['1,234*', 1234], ['89.63', 89.63], ['2026', 2026], ['.45', 0.45],
  ] as const) it(`${text} is ${value}`, () => assert.equal(parseFigure(text), value));
  // Digits lost or commas in odd places mean the text was not read well.
  for (const text of ['1,23', '12,3456', '1.234,56', '1,234,56', '(1,234', '12%', 'N.A.', '', '(', '1,2,3', '(-5)', '1O3', '99999999999999999999']) it(`"${text}" is not read`, () => assert.equal(parseFigure(text), null));
  it('tells amounts from note numbers and years', () => assert.deepEqual(['1,234', '(56)', '12.50', '2026', '7', '3.1', '15'].map(isAmount), [true, true, true, false, false, false, false]));
});
