import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Answer } from '../../../contracts/copilot.ts';
import { checkText, cleanUncited, quoteIsVerbatim, trimAnswer, validateAnswer, type EvidenceIndex } from './answer.ts';
import type { Fact } from './factsheet.ts';

const fact = (id: string, label: string, value: number | null, unit: Fact['unit'], currency?: 'INR' | 'USD'): [string, Fact] =>
  [id, { id, label, value, unit, currency, source: 'test', asOf: '2026-03-31' }];
const evidence: EvidenceIndex = {
  facts: new Map([
    fact('f1', 'ROCE, year to 31 March 2026', 23.4, 'percent'),
    fact('f2', 'Revenue, year to 31 March 2026', 5e9, 'currency', 'INR'), // 500 crore
    fact('f3', 'Profit growth (YoY)', -12, 'percent'),
    fact('f4', 'Market value', 3.142e12, 'currency', 'INR'),
    fact('f5', 'Receivable days', 62, 'count'),
    fact('f6', 'Revenue (USD)', 2.5e9, 'currency', 'USD'),
    fact('f7', 'EPS', 314000, 'currency', 'INR'),
    fact('f8', 'Gross margin', null, 'percent'),
  ]),
  passages: new Map([
    ['p1', { id: 'p1', text: 'Order book stood at Rs. 1,250 crore as of March 31, 2026. EBITDA margin declined by 150 bps to 18.2%. We expect capex of ₹300 crore in FY27.' }],
    ['p2', { id: 'p2', text: 'Attrition was 12%, a reduction from last year. Headcount doubled over the period.' }],
  ]),
};
const issues = (text: string, ids: string[]) => checkText({ where: 'x', text, citationIds: ids, requireCitation: true }, evidence).map((i) => i.kind);
const passes = (text: string, ...ids: string[]) => assert.deepEqual(issues(text, ids), [], text);
const fails = (kind: string, text: string, ...ids: string[]) => assert.ok(issues(text, ids).includes(kind as never), `expected ${kind}: ${text}`);

describe('numbers against facts', () => {
  it('rejects invented numbers', () => {
    fails('unsupported_number', 'ROCE was 31%.', 'f1');
    fails('unsupported_number', 'ROCE was 23.4%, against 19.8% before.', 'f1');
    fails('unsupported_number', 'Receivable days fell to 5 days.', 'f5');
  });
  it('rejects the right digits in the wrong unit', () => {
    fails('unsupported_number', 'ROCE was 23.4x.', 'f1');
    fails('unsupported_number', 'ROCE was ₹23.4 crore.', 'f1');
    fails('unsupported_number', 'Revenue was $500 crore.', 'f2');
    fails('unsupported_number', 'Receivables take 62%.', 'f5');
    fails('unsupported_number', 'ROCE rose 23.4 percentage points.', 'f1');
  });
  it('rejects the wrong sign', () => {
    fails('unsupported_number', 'Profit grew 12%.', 'f3');
    passes('Profit fell 12%.', 'f3');
  });
  it('converts between crore, lakh, million and billion', () => {
    for (const t of ['₹500 crore', '₹50,000 lakh', '₹5 billion', 'Rs 5,000 million', 'INR 500 cr']) passes(`Revenue was ${t}.`, 'f2');
    for (const t of ['₹500 lakh', '₹5 crore', '₹500 million', '₹50 billion', '₹5,000 crore']) fails('unsupported_number', `Revenue was ${t}.`, 'f2');
    passes('Revenue was $2.5 billion.', 'f6');
  });
  it('reads lakh crore as one magnitude', () => {
    passes('Market value is ₹3.14 lakh crore.', 'f4');
    fails('unsupported_number', 'EPS is ₹3.14 lakh crore.', 'f7');
    fails('unsupported_number', 'Market value is ₹3.14 lakh.', 'f4');
  });
  it('rejects a citation to a fact that does not contain the number', () => fails('unsupported_number', 'ROCE was 23.4%.', 'f5'));
  it('rejects any value for a fact that is not available', () => fails('unsupported_number', 'Gross margin was 40%.', 'f8'));
  it('is not fooled by other digits, hidden characters or words', () => {
    fails('unsupported_number', 'ROCE was ३१%.', 'f1');
    fails('unsupported_number', 'ROCE was ３１%.', 'f1');
    fails('unsupported_number', 'ROCE was 3\u200b1%.', 'f1');
    fails('unsupported_number', 'ROCE was thirty one percent.', 'f1');
    fails('unsupported_number', 'Profit doubled.', 'f1');
    fails('unsupported_number', 'Revenue rose three-fold.', 'f2');
    passes('ROCE was २३.४%.', 'f1');
  });
  it('checks dates too', () => {
    passes('In the year to 31 March 2026, ROCE was 23.4%.', 'f1');
    fails('unsupported_number', 'In the year to 30 June 2026, ROCE was 23.4%.', 'f1');
  });
});

describe('rounding', () => {
  const near: EvidenceIndex = { facts: new Map([fact('r1', 'Revenue', 0.55e12, 'currency', 'INR'), fact('r2', 'Debt to equity', 0.51, 'ratio'), fact('r3', 'ROCE', 18.2, 'percent'), fact('r4', 'Net bad loans', 0.049, 'percent')]), passages: new Map() };
  const ok = (text: string, id: string) => !checkText({ where: '', text, citationIds: [id], requireCitation: true }, near).some((i) => i.kind === 'unsupported_number');
  it('refuses rounding that moves a figure by more than 1%', () => { for (const [t, id] of [['Revenue was ₹1 lakh crore.', 'r1'], ['Revenue was ₹60,000 crore.', 'r1'], ['Debt to equity was 1x.', 'r2'], ['Debt to equity was 0.5.', 'r2'], ['ROCE was 18%.', 'r3']]) assert.equal(ok(t, id), false, t); });
  it('accepts fine rounding and the figure we display', () => { for (const [t, id] of [['Revenue was ₹55,000 crore.', 'r1'], ['Revenue was ₹0.55 lakh crore.', 'r1'], ['Debt to equity was 0.51.', 'r2'], ['ROCE was 18.2%.', 'r3'], ['Net bad loans were 0.05%.', 'r4']]) assert.equal(ok(t, id), true, t); });
});

describe('numbers against passages', () => {
  it('accepts the same value and unit', () => {
    passes('The order book was ₹1,250 crore.', 'p1');
    passes('The order book was ₹1,250 crore as of 31 March 2026.', 'p1');
    passes('EBITDA margin fell 150 bps to 18.2%.', 'p1');
    passes('Headcount doubled.', 'p2');
  });
  it('rejects rounding, other units, flipped direction and missing units', () => {
    fails('unsupported_number', 'The order book was ₹1,300 crore.', 'p1');
    fails('unsupported_number', 'EBITDA margin was 18%.', 'p1');
    fails('unsupported_number', 'The order book was $1,250 crore.', 'p1');
    fails('unsupported_number', 'The order book was 1,250.', 'p1');
    fails('unsupported_number', 'EBITDA margin rose 150 bps.', 'p1');
    fails('unsupported_number', 'Attrition grew 12%.', 'p2');
  });
});

describe('periods', () => {
  it('rejects a right number in the wrong period', () => {
    passes('Capex of ₹300 crore is expected in FY27.', 'p1');
    fails('unsupported_number', 'Capex of ₹300 crore is expected in FY28.', 'p1');
    fails('unsupported_number', 'ROCE was 23.4% in FY25.', 'f1');
    fails('unsupported_number', 'ROCE was 23.4% in 2021.', 'f1');
  });
  it('accepts the ways a period is written', () => { for (const t of ['in FY26', 'in FY2026', 'in FY 2025-26', 'in 2026', 'in the year to March 2026']) passes(`ROCE was 23.4% ${t}.`, 'f1'); });
});

describe('citations and quotes', () => {
  it('needs a known citation on every block', () => {
    fails('missing_citation', 'Margins are stable.');
    fails('unknown_citation', 'Margins are stable.', 'f99');
    fails('missing_citation', 'Margins are stable.', 'f99');
  });
  it('checks quotes word for word', () => {
    passes('Management said “We expect capex of ₹300 crore in FY27”.', 'p1');
    fails('altered_quote', 'Management said "We guide for strong growth ahead".', 'p1');
    fails('altered_quote', 'Management said "We expect capex of ₹300 crore in FY27".', 'p2');
  });
  it('does not match a quote inside a longer number or word', () => {
    assert.equal(quoteIsVerbatim('250 crore', 'Order book of 1,250 crore'), false);
    assert.equal(quoteIsVerbatim('sales of 12', 'sales of 12.5'), false);
    assert.equal(quoteIsVerbatim('Sales   of 12.5', 'sales of 12.5 rose'), true);
    assert.equal(quoteIsVerbatim('', 'anything'), false);
  });
});

describe('advice', () => {
  const cited = (t: string) => issues(t, ['f1']);
  it('blocks English and Hinglish advice', () => {
    for (const t of [
      'This is a good buy.', 'It is worth buying now.', 'The stock is undervalued.', 'You should definitely invest.', 'An attractive entry point.',
      'Do not sell.', 'Put 10% of your portfolio here.', 'Abhi kharid lo.', 'Kharidna chahiye.', 'Ab bech do.', 'Hold karo.', 'Buy kar lo.',
      'This is a stock to own for the long run.', 'The shares look cheap at this price.', 'Now is a good moment to load up.', 'The share price will likely double.', 'It deserves a place in a long-term portfolio.', 'Investors would be wise to stay invested.',
      'Shares are attractively priced.', 'Get out before the next result.', 'இந்த பங்கை வாங்குங்கள்', 'હમણાં જ ખરીદો', 'এখনই কিনুন', 'ఇప్పుడే కొనండి', 'Average down here.', 'Take some profits.', 'Start a small position.', 'The stock is set to outperform.', 'Время покупать',
      'Paisa laga do.', 'Isme se nikal jao.', 'Pakka badhega.', 'Paisa double ho jayega.', 'यह शेयर खरीदें।', 'अब बेच दो', 'B\u200buy the stock.',
    ]) assert.ok(cited(t).includes('advisory_language'), t);
  });
  it('leaves ordinary prose alone', () => {
    for (const t of [
      'The company invested in new plants.', 'Promoters hold a majority stake.', 'The company sold its stake in a subsidiary.', 'The board approved a buyback.',
      'Investors should note that the auditor changed.', 'The company took a stake in a rival.', 'Prices of copper may rise.', 'The bank gets funding from deposits.', 'Raw material prices could fall.', 'The company has a place in the cables market.', 'Management will invest in capacity.', 'Management said it would hold prices steady.', 'The company exited the retail business.',
    ]) assert.ok(!cited(t).includes('advisory_language'), t);
  });
});

const answer = (over: Partial<Answer> = {}): Answer => ({
  headline: 'ROCE was 23.4%.', headlineCitationIds: ['f1'],
  sections: [{ title: 'Returns', blocks: [{ text: 'ROCE was 23.4%.', citationIds: ['f1'] }, { text: 'ROCE will be 40%.', citationIds: ['f1'] }] }],
  gaps: [], followUps: [], ...over,
});

describe('whole answers', () => {
  it('checks the headline', () => {
    const v = validateAnswer(answer({ headline: 'ROCE was 50%.' }), evidence);
    assert.ok(v.issues.some((i) => i.where === 'headline' && i.kind === 'unsupported_number'));
  });
  it('trims only what failed and says so', () => {
    const t = trimAnswer(answer({ headline: 'A clear buy.' }), evidence);
    assert.equal(t.removed, 1); assert.equal(t.kept, 1); assert.equal(t.headlineReplaced, true);
    assert.equal(t.answer.headline, 'ROCE was 23.4%.');
    assert.equal(t.answer.gaps.length, 1);
    assert.equal(validateAnswer(t.answer, evidence).ok, true);
  });
  it('reports nothing left', () => assert.equal(trimAnswer(answer({ sections: [{ title: 'x', blocks: [{ text: 'ROCE is 99%.', citationIds: ['f1'] }] }] }), evidence).kept, 0));
  it('fails an answer with no blocks', () => assert.equal(validateAnswer(answer({ sections: [] }), evidence).ok, false));
  it('closes the uncited side doors', () => {
    const c = cleanUncited(answer({
      sections: [{ title: 'Buy below ₹900', blocks: [] }], gaps: ['Margins may hit 45%.', 'No segment data.'], followUps: ['Kharid lo?', 'What changed in working capital?'],
    }), evidence);
    assert.equal(c.sections[0].title, 'What the sources show');
    assert.deepEqual(c.gaps, ['Not in the sources we have: segment data.', 'Some of what you asked is not in the sources we have.']);
    assert.deepEqual(c.followUps, ['What changed in working capital?']);
  });
});
