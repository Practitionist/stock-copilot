import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FactSheet } from './factsheet.ts';
import { extractNumbers, findAdvisoryLanguage, validateNarrative } from './grounding.ts';

const sheet: FactSheet = {
  instrument: { exchange: 'NSE', symbol: 'EXAMPLE', name: 'Example Ltd' },
  generatedAt: '2026-11-11T00:00:00Z',
  facts: [
    { id: 'f1', label: 'ROCE FY2025', value: 23.456, unit: 'percent', source: 'computed:ratios@1', asOf: '2025-03-31' },
    { id: 'f2', label: 'Market cap', value: 3.142e12, unit: 'currency', currency: 'INR', source: 'vendor:eod', asOf: '2026-11-10' },
    { id: 'f3', label: 'P/E (trailing)', value: 41.2, unit: 'ratio', source: 'computed:ratios@1', asOf: '2026-11-10' },
    { id: 'f4', label: 'Price vs 50-day moving average', value: -3.1, unit: 'percent', source: 'computed:indicators@1', asOf: '2026-11-10' },
    { id: 'f5', label: 'Beneish M-Score', value: null, unit: 'score', source: 'computed:beneish-8var@1', asOf: '2025-03-31' },
    { id: 'f6', label: 'Revenue growth FY2025', value: 12, unit: 'percent', source: 'computed:returns@1', asOf: '2025-03-31' },
    { id: 'f7', label: 'Net profit growth FY2025', value: -12, unit: 'percent', source: 'computed:returns@1', asOf: '2025-03-31' },
    { id: 'f8', label: 'Debt to equity', value: 0.35, unit: 'ratio', source: 'computed:ratios@1', asOf: '2025-03-31' },
    { id: 'f9', label: 'ROCE (fraction)', value: 0.35, unit: 'fraction', source: 'computed:ratios@1', asOf: '2025-03-31' },
    { id: 'f10', label: 'Revenue FY2025', value: 5e9, unit: 'currency', currency: 'INR', source: 'vendor:filings', asOf: '2025-03-31' },
    { id: 'f11', label: 'Piotroski F-Score', value: 7, unit: 'score', source: 'computed:piotroski@2', asOf: '2025-03-31' },
    { id: 'f12', label: 'Shares outstanding', value: 1.25e8, unit: 'count', source: 'vendor:filings', asOf: '2025-03-31' },
  ],
};

const check = (text: string, factIds: string[] = []) => validateNarrative([{ text, factIds }], sheet);
const unsupported = (text: string, factIds: string[] = []) =>
  check(text, factIds)
    .issues.filter((i) => i.kind === 'unsupported_number')
    .map((i) => i.detail.replace(/ does not match any cited fact$/, ''));

describe('currency of an amount', () => {
  const usd: FactSheet = { ...sheet, facts: [{ id: 'f1', label: 'Infosys: Revenue', value: 1.9277e10, unit: 'currency', currency: 'USD', source: 't', asOf: '2025-03-31' }] };
  const ok = (text: string) => validateNarrative([{ text, factIds: ['f1'] }], usd).issues.every((i) => i.kind !== 'unsupported_number');
  it('accepts dollars and refuses the same digits as rupees', () => {
    for (const text of ['Revenue was $19.28 billion.', 'Revenue was 19.28 billion US dollars.', 'Revenue was 19.28 billion.']) assert.ok(ok(text), text);
    for (const text of ['Revenue was ₹19.28 billion.', 'Revenue was 19.28 billion rupees.', 'Revenue was ₹1,927.7 crore.', 'Revenue was 1,927.7 crore.']) assert.ok(!ok(text), text);
  });
});

describe('extractNumbers', () => {
  it('understands Indian grouping, crore and percentages', () => {
    const [mcap] = extractNumbers('Market cap is ₹3,14,200 Cr.');
    assert.equal(mcap.value, 3.142e12);
    const [pct] = extractNumbers('ROCE of 23.5%');
    assert.equal(pct.value, 23.5);
    assert.equal(pct.isPercent, true);
  });
  it('ignores ISO dates', () => {
    assert.deepEqual(extractNumbers('as of 2025-03-31'), []);
  });

  it('extracts numbers after Rs. / Rs and with no leading zero', () => {
    const [a] = extractNumbers('Revenue was Rs.500 crore.');
    assert.equal(a.value, 5e9);
    assert.equal(a.currency, 'INR');
    const [b] = extractNumbers('Capex of Rs. 500 this year');
    assert.equal(b.value, 500);
    assert.equal(b.currency, 'INR');
    const [c] = extractNumbers('Yield of .5% only');
    assert.equal(c.value, 0.5);
    assert.equal(c.isPercent, true);
    const [d] = extractNumbers('Debt of US$ 1.2 bn');
    assert.equal(d.value, 1.2e9);
    assert.equal(d.currency, 'USD');
  });

  it('never merges a comma-separated list into one number', () => {
    assert.deepEqual(extractNumbers('scores of 10,20,30').map((n) => n.value), [10, 20, 30]);
    assert.deepEqual(extractNumbers('in 2022, 2023 and 2024').map((n) => n.value), [2022, 2023, 2024]);
    assert.deepEqual(extractNumbers('in 2022,2023,2024').map((n) => n.value), [2022, 2023, 2024]);
    assert.deepEqual(extractNumbers('1,234,5678').map((n) => n.value), [1, 234, 5678]);
  });

  it('keeps valid Indian and western digit grouping', () => {
    assert.deepEqual(extractNumbers('12,34,567').map((n) => n.value), [1234567]);
    assert.deepEqual(extractNumbers('1,234,567').map((n) => n.value), [1234567]);
    assert.deepEqual(extractNumbers('1,00,000.50').map((n) => n.value), [100000.5]);
    assert.deepEqual(extractNumbers('123,456').map((n) => n.value), [123456]);
  });
});

describe('years and counts need context', () => {
  it('passes years only in year context', () => {
    for (const text of [
      'Margins were stable in 2024.',
      'In FY2024 margins were stable.',
      'In FY2024-25 margins were stable.',
      'In FY24 margins were stable.',
      'Margins were stable in 2023-24.',
      'Margins have been stable since 2019.',
      'Margins were stable in Q3 FY26.',
      'Margins were stable in 2022, 2023 and 2024.',
      'Margins were stable from 2019 to 2024.',
      'Margins were stable during March 2025.',
    ]) {
      assert.deepEqual(unsupported(text), [], text);
    }
  });

  it('passes small integers only in count or ordinal context', () => {
    for (const text of [
      'The stock clears 3 of 7 pillars.',
      'The model uses 9 signals.',
      'Margins rose for two years.',
      'Over the 10-year window margins rose.',
      'Margins rose for 3 consecutive quarters.',
      'It is the 2nd largest segment.',
      'Over the trailing 12 months margins rose.',
    ]) {
      assert.deepEqual(unsupported(text), [], text);
    }
  });

  it('checks numbers that only look like years or counts', () => {
    assert.deepEqual(unsupported('It has a Piotroski score of 8.'), ['"8"']);
    assert.deepEqual(unsupported('Shares closed at ₹2,050.'), ['"₹2,050"']);
    assert.deepEqual(unsupported('Shares closed at 2050.'), ['"2050"']);
    assert.deepEqual(unsupported('The score is 3.'), ['"3"']);
    // Grounded when the fact is cited.
    assert.deepEqual(unsupported('It has a Piotroski score of 7.', ['f11']), []);
  });
});

describe('sign checks', () => {
  it('rejects a claimed direction that contradicts the fact', () => {
    assert.equal(check('Revenue grew 12%.', ['f7']).ok, false);
    assert.equal(check('Revenue was +12%.', ['f7']).ok, false);
    assert.equal(check('Net profit fell 12%.', ['f6']).ok, false);
    assert.equal(check('Net profit changed by −12%.', ['f6']).ok, false);
    assert.equal(check('Price is 3.1% above its 50-day average.', ['f4']).ok, false);
  });
  it('accepts a claimed direction that agrees with the fact', () => {
    assert.deepEqual(unsupported('Revenue grew 12%.', ['f6']), []);
    assert.deepEqual(unsupported('Revenue was +12% higher.', ['f6']), []);
    assert.deepEqual(unsupported('Net profit fell 12%.', ['f7']), []);
    assert.deepEqual(unsupported('Net profit declined by 12%.', ['f7']), []);
    assert.deepEqual(unsupported('Net profit was 12% lower.', ['f7']), []);
    assert.deepEqual(unsupported('Net profit changed by −12%.', ['f7']), []);
    assert.deepEqual(unsupported('Price is 3.1% below its 50-day average.', ['f4']), []);
  });
  it('compares unsigned levels by magnitude', () => {
    assert.deepEqual(unsupported('Net profit growth was 12% negative territory.', ['f7']), []);
    assert.deepEqual(unsupported('ROCE improved to 23.5%.', ['f1']), []);
  });
});

describe('unit checks', () => {
  it('a percentage matches only percent or fraction facts', () => {
    assert.equal(check('Debt to equity is 35%.', ['f8']).ok, false); // ratio
    assert.equal(check('P/E is 41.2%.', ['f3']).ok, false);
    assert.deepEqual(unsupported('ROCE is 35%.', ['f9']), []); // fraction 0.35 <-> 35%
    assert.deepEqual(unsupported('ROCE is 35 per cent.', ['f9']), []);
    assert.deepEqual(unsupported('ROCE is 0.35.', ['f9']), []);
  });
  it('a multiple matches only ratio facts', () => {
    assert.deepEqual(unsupported('Debt to equity is 0.35x.', ['f8']), []);
    assert.deepEqual(unsupported('P/E is 41.2 times earnings.', ['f3']), []);
    assert.equal(check('ROCE is 23.5x.', ['f1']).ok, false);
    assert.equal(check('Revenue growth was 12 times.', ['f6']).ok, false);
  });
  it('a currency-marked number matches only currency facts in that currency', () => {
    assert.deepEqual(unsupported('Revenue was Rs.500 crore.', ['f10']), []);
    assert.deepEqual(unsupported('Revenue was INR 500 crore.', ['f10']), []);
    assert.deepEqual(unsupported('Revenue was ₹5 bn.', ['f10']), []);
    assert.equal(check('Revenue was $500 crore.', ['f10']).ok, false); // USD vs INR
    assert.equal(check('The P/E is ₹41.2.', ['f3']).ok, false);
    assert.equal(check('ROCE is ₹23.5.', ['f1']).ok, false);
    assert.equal(check('Revenue growth was 12 crore.', ['f6']).ok, false);
    // Magnitude words without a currency mark may also be share counts.
    assert.deepEqual(unsupported('There are 12.5 crore shares.', ['f12']), []);
  });
  it('checks Rs.500 crore and .5% instead of skipping them', () => {
    assert.deepEqual(unsupported('Revenue was Rs.500 crore.'), ['"Rs.500 crore"']);
    assert.deepEqual(unsupported('Capex was Rs. 500.'), ['"Rs. 500"']);
    assert.deepEqual(unsupported('The yield is .5%.'), ['".5%"']);
  });
});

describe('validateNarrative', () => {
  it('accepts numbers that match cited facts within display rounding', () => {
    const r = validateNarrative(
      [
        { text: 'ROCE was 23.5% in FY2025, on a market cap of ₹3,14,200 Cr.', factIds: ['f1', 'f2'] },
        { text: 'The stock trades at 41.2x trailing earnings, 3.1% below its 50-day average.', factIds: ['f3', 'f4'] },
      ],
      sheet
    );
    assert.deepEqual(r.issues, []);
    assert.equal(r.ok, true);
  });

  it('rejects a number that is not in the cited facts', () => {
    const r = validateNarrative([{ text: 'ROCE was 31% last year.', factIds: ['f1'] }], sheet);
    assert.equal(r.ok, false);
    assert.equal(r.issues[0].kind, 'unsupported_number');
  });

  it('rejects a correct number when its fact is not cited in that paragraph', () => {
    const r = validateNarrative([{ text: 'P/E is 41.2x.', factIds: [] }], sheet);
    assert.equal(r.ok, false);
  });

  it('rejects unknown fact ids', () => {
    const r = validateNarrative([{ text: 'Margins are stable.', factIds: ['f99'] }], sheet);
    assert.equal(r.issues[0].kind, 'unknown_fact');
  });

  it('never accepts a value for a fact that is not available', () => {
    const r = validateNarrative([{ text: 'The M-Score is -2.5.', factIds: ['f5'] }], sheet);
    assert.equal(r.ok, false);
  });

  it('allows years and small counts in context without a citation', () => {
    const r = validateNarrative([{ text: 'Across 3 segments since 2019, the data is incomplete.', factIds: [] }], sheet);
    assert.equal(r.ok, true);
  });
});

describe('advisory language', () => {
  it('flags a personal choice, and not a choice the company made', () => {
    for (const t of ['My pick is HDFC Bank.', 'My personal pick would be Wipro.', 'Our favourite of the two is Infosys.', 'I would pick HDFC Bank.', 'I’d go with Wipro.', 'I prefer Infosys.', 'My vote goes to HDFC Bank.', 'If I had to choose, it is Wipro.', 'Of the two, HDFC Bank wins.', 'HDFC Bank is the winner here.', 'These margins make a strong case for owning Wipro.', 'There is a good case to buy it.']) assert.ok(findAdvisoryLanguage(t).length > 0, t);
    for (const t of ['The board picked a new auditor.', 'Management chose to close the plant.', 'Our bank had 34.75% of deposits in current and savings accounts.', 'The company wins large contracts.', 'The court case for the unpaid tax is open.', 'Wipro won a contract from a bank.']) assert.deepEqual(findAdvisoryLanguage(t), [], t);
  });
  it('flags recommendations, targets, sizing and guarantees', () => {
    for (const text of [
      'We recommend accumulating on dips.',
      'Investors should buy the stock below this level.',
      'Our target price is higher.',
      'Use a stop-loss under the 200-day average.',
      'A half-Kelly position is appropriate.',
      'Returns are guaranteed.',
      'We rate it a strong buy.',
      'Buy on dips.',
      'Investors can keep buying on dips.',
      'Accumulate.',
      'Rating: Accumulate.',
      'Accumulate below the 200-day average.',
      'It may be time to exit the stock.',
      'We estimate a fair value of ₹2,500 per share.',
      'The fair value of the stock is well above the price.',
      'That implies an upside of 25%.',
      'Our price target is higher.',
      'Target prices have been raised.',
      'We are bullish on the stock.',
      'We remain cautiously bearish.',
      'Stay bullish.',
      'The analysts are bullish on the company.',
      'This is a guaranteed return.',
      'We guarantee 20% returns.',
      'Hold.',
      'Investors should avoid the stock.',
    ]) {
      assert.ok(findAdvisoryLanguage(text).length > 0, `expected to flag: ${text}`);
    }
  });
  it('does not flag ordinary descriptive prose', () => {
    for (const text of [
      'Promoters hold 45% of the company.',
      'Sell-side analysts cover the stock.',
      'Sales grew while receivables were flat.',
      'The company plans to buy back shares, per its filing.',
      'The company has given corporate guarantees of ₹500 crore to its subsidiaries.',
      'Bank guarantees outstanding rose during the year.',
      'Contingent liabilities include guarantees given on behalf of a joint venture.',
      'The Supertrend indicator is in an uptrend.',
      'A bullish engulfing pattern formed on the daily chart.',
      'Investments are carried at fair value through OCI.',
      'The fair value of investments is measured under Ind AS 113.',
      'The fair value of the stock options granted was expensed.',
      'Holdings by mutual funds increased.',
      'The promoter could sell part of its stake to meet minimum public shareholding norms.',
      'Exit multiples in the sector have fallen.',
      'The company accumulated losses over the period.',
      'Capital allocation has favoured buybacks.',
    ]) {
      assert.deepEqual(findAdvisoryLanguage(text), [], `false positive: ${text}`);
    }
  });
});
