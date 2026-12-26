import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { furnitureOf, GONE, unitsOf } from './page.ts';

describe('the unit of an amount', () => {
  const row = 'Claims not acknowledged as debts 1,234 1,100', said = null;
  it('is the one the page gives for all of its amounts', () => {
    for (const [mark, want] of [['(₹ in millions, except share and per share data, unless otherwise stated)', '₹ million'], ['(I in millions, except share and per share data, unless otherwise stated)', '₹ million'], ['(All amounts in ₹ lakhs, unless otherwise stated)', '₹ lakh'], ['(US$ in millions, unless otherwise stated)', 'US$ million']] as const) assert.equal(unitsOf(`${mark}\nTax claims of ₹ 5,200 are open.`)(said), want, mark);
  });
  it('is the one above a row, however a font prints the sign', () => {
    for (const [mark, want] of [['(₹ in crore)', '₹ crore'], ['(` crore)', '₹ crore'], ['(C in ‘000)', '₹ thousand'], ['(R in ‘000s)', '₹ thousand'], ['in ` Lakhs', '₹ lakh'], ['(Rs. in lakhs)', '₹ lakh'], ['` in Million', '₹ million']] as const) assert.equal(unitsOf(`${mark}\n${row}`)(row), want, mark);
  });
  it('names no currency that the page does not name', () => {
    for (const mark of ['(Amounts in millions, unless otherwise stated)', '(All figures in millions, unless otherwise stated)']) assert.equal(unitsOf(`${mark}\nClaims of 5,200 are open.`)(said), 'million', mark);
    assert.equal(unitsOf('(Amounts in crore)\n' + row)(row), 'crore');
    assert.equal(unitsOf('(Amount in ₹ crore)\n' + row)(row), '₹ crore');
  });
  it('is not guessed', () => {
    // A sentence near a table in crore can speak of plain rupees.
    assert.equal(unitsOf(`(₹ in crore)\nTotal 14 12\nThe RBI imposed a penalty of ₹ 11,850.`)(said), null);
    assert.equal(unitsOf(`${row}\n(₹ in crore)\nTotal 14 12`)(row), null);
    assert.equal(unitsOf(`(₹ in lakhs)\nTotal 14 12\n${'More words about the year. '.repeat(40)}\n${row}\n(₹ in crore)`)(row), null);
    assert.equal(unitsOf(`The company paid ₹ 14 crore.\n${row}`)(row), null);
  });
});

const NAMES = ['Ape', 'Bee', 'Fox', 'Cow', 'Dog', 'Elk', 'Gnu', 'Hen', 'Ibex', 'Jay'];
describe('running headers', () => {
  const pages = new Map(Array.from({ length: 30 }, (_, i) => [i + 1, [`${i + 1}Example Pumps Limited Integrated Annual Report 2025-26 Notes to the Financial Statements ${NAMES[i % 10]}${'xyz'[i % 3]} is told on this page.`, 'In our opinion and to the best of our knowledge it is so.', 'During the year ended March 31, 2026, the RBI did nothing.', 'More text.'].join('\n')] as const));
  it('go, with the page number, and the sentence behind them stays', () => {
    const out = furnitureOf(pages)(3, pages.get(3)!).split('\n');
    assert.deepEqual(out.slice(0, 2), [GONE, 'Foxz is told on this page.']);
  });
  it('are not sentences that open many pages', () => {
    const out = furnitureOf(pages)(3, pages.get(3)!).split('\n');
    assert.deepEqual(out.slice(2, 4), pages.get(3)!.split('\n').slice(1, 3));
  });
  it('are left alone inside a page, and in a short document', () => {
    const line = 'Example Pumps Limited Integrated Annual Report 2025-26 Notes', body = [...Array(12).fill('Some text.'), line, ...Array(8).fill('Some text.')].join('\n');
    assert.ok(furnitureOf(new Map([...pages, [31, body]]))(31, body).includes(line));
    const few = new Map([[1, `${line}\nText.`], [2, `${line}\nText.`]]);
    assert.ok(furnitureOf(few)(1, few.get(1)!).includes(line));
  });
});
