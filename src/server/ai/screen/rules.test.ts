import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { screenQuerySchema } from '../../../contracts/screener.ts';
import { parseScreenByRules } from './rules.ts';

const run = (text: string) => { const r = parseScreenByRules(text); screenQuerySchema.parse(r.query); return { ...r, filters: r.query.filters.map((f) => `${f.metricKey} ${f.operator} ${f.value}`) }; };
const CR = 1e7;
/** What a person might type, the filters it must give, and how many parts must be reported as not understood. */
const PHRASES: [string, string[], number?][] = [
  ['low debt companies growing profit over 15%', ['debt_to_equity LTE 0.5', 'profit_growth_yoy GTE 15']],
  ['companies growing sales over 20% with ROCE above 18%', ['revenue_growth_yoy GTE 20', 'roce GT 18']],
  ['profit growth above 15%', ['profit_growth_yoy GTE 15']],
  ['15% profit growth for 3 years', ['profit_cagr_3y GTE 15']],
  ['sales growing at 12% for the last 5 years', ['revenue_cagr_5y GTE 12']],
  ['3 year sales CAGR of 15% or more', ['revenue_cagr_3y GTE 15']],
  ['sales and profit growth above 15%', ['revenue_growth_yoy GTE 15', 'profit_growth_yoy GTE 15']],
  ['growing profit and sales over 10%', ['profit_growth_yoy GTE 10', 'revenue_growth_yoy GTE 10']],
  ['cash generating businesses with no debt', ['debt_to_equity LTE 0.05', 'fcf GT 0']],
  ['debt free smallcaps with good ROE', ['debt_to_equity LTE 0.05', `market_cap LT ${30_000 * CR}`, 'roe GTE 15']],
  ['high ROCE low debt stocks', ['roce GTE 20', 'debt_to_equity LTE 0.5']],
  ['consistent growth companies with high ROCE', ['revenue_cagr_3y GTE 10', 'profit_cagr_3y GTE 10', 'roce GTE 20']],
  ['consistent profit growth and zero pledge', ['profit_cagr_3y GTE 10', 'promoter_pledge LTE 0']],
  ['no pledge, promoter holding above 50%', ['promoter_pledge LTE 0', 'promoter_holding GT 50']],
  ['low pledge and high promoter holding', ['promoter_pledge LTE 5', 'promoter_holding GTE 50']],
  ['banks with low bad loans', ['net_npa LTE 1']],
  ['private banks with NIM above 3.5% and gross NPA below 2%', ['nim GT 3.5', 'gross_npa LT 2']],
  ['NBFCs with net NPA under 1% and strong capital adequacy', ['net_npa LT 1', 'capital_adequacy GTE 15']],
  ['banks with CASA more than 40%', ['casa GT 40']],
  ['revenue above 1000 crore and market cap below 20,000 crore', [`revenue GT ${1000 * CR}`, `market_cap LT ${20_000 * CR}`]],
  ['market cap over 1 lakh crore', [`market_cap GT ${1e5 * CR}`]],
  ['turnover of at least 500 lakh', ['revenue GTE 50000000']],
  ['sales 500 cr+ and OPM 20%+', [`revenue GTE ${500 * CR}`, 'operating_margin GTE 20']],
  ['market cap between 5000 and 20000 crore', [`market_cap GTE ${5000 * CR}`, `market_cap LTE ${20_000 * CR}`]],
  ['mcap 500-5000 cr, PE under 20', [`market_cap GTE ${500 * CR}`, `market_cap LTE ${5000 * CR}`, 'pe LT 20']],
  ['ROCE 20 se zyada aur debt to equity 0.5 se kam', ['roce GT 20', 'debt_to_equity LT 0.5']],
  ['kam karz wali companies jinka profit growth 15% se zyada ho', ['debt_to_equity LTE 0.5', 'profit_growth_yoy GTE 15']],
  ['profitable midcaps with interest coverage above 5 times', ['net_income GT 0', `market_cap GTE ${30_000 * CR}`, `market_cap LT ${1e5 * CR}`, 'interest_cover GT 5']],
  ['ROE 15%, D/E 0.3, positive free cash flow', ['fcf GT 0', 'roe GTE 15', 'debt_to_equity LTE 0.3']],
  ['Piotroski score at least 7 and promoter pledge at most 5%', ['piotroski_f GTE 7', 'promoter_pledge LTE 5']],
  ['receivable days below 60 with good margins', ['receivable_days LT 60', 'operating_margin GTE 15']],
  ['P/E between 10 and 20 and roce >= 18%', ['pe GTE 10', 'pe LTE 20', 'roce GTE 18']],
  ['net npa below 1%, gross npa below 3%', ['net_npa LT 1', 'gross_npa LT 3']],
  // Parts that must be reported
  ['ROCE above 20% and honest management', ['roce GT 20'], 1],
  ['undervalued stocks with high ROE', ['roe GTE 15'], 1],
  ['high dividend yield and low debt', ['debt_to_equity LTE 0.5'], 1],
  ['fast growing companies', [], 1],
  ['pharma companies with ROCE above 15%', ['roce GT 15'], 1],
  ['good banks', [], 1],
  ['ROCE above 15% for 5 years', ['roce GT 15'], 1],
  ['5 year profit growth above 10%', [], 1],
  ['ROCE above 500 crore and market cap above 20%', [], 2],
  ['PE 20', [], 1],
];

describe('phrases Indian investors type', () => {
  for (const [text, expected, missed = 0] of PHRASES) it(text, () => {
    const r = run(text);
    assert.deepEqual([...r.filters].sort(), [...expected].sort());
    assert.equal(r.notUnderstood.length, missed, JSON.stringify(r.notUnderstood));
  });
});

/** A negation is turned round or reported. It is never read as if the word were missing. */
const NEGATED: [string, string[], number?][] = [
  ['ROE not above 20', ['roe LTE 20']], ['ROE above 20', ['roe GT 20']], ['ROE no more than 20%', ['roe LTE 20']], ['ROE not more than 20%', ['roe LTE 20']], ['ROE no less than 20%', ['roe GTE 20']],
  ["debt to equity isn't below 1", ['debt_to_equity GTE 1']], ['debt to equity isn’t above 1', ['debt_to_equity LTE 1']], ["companies whose PE doesn't exceed 25", ['pe LTE 25']], ['ROCE never below 15%', ['roce GTE 15']],
  ['without ROE above 20', ['roe LTE 20']], ['excluding companies with ROE above 20', ['roe LTE 20']], ["stocks that aren't above 20% ROE", ['roe LTE 20']], ['not at least 20% ROE', ['roe LT 20']], ['ROE not 20 or more', ['roe LT 20']],
  ['ROE 20 se zyada nahi', ['roe LTE 20']], ['neither ROE above 20 nor ROCE above 10', ['roe LTE 20', 'roce LTE 10']], ['ROE above 20 and PE not above 30', ['roe GT 20', 'pe LTE 30']], ['ROE not above 20 ROCE above 15', ['roe LTE 20', 'roce GT 15']],
  ['companies not growing profit over 15%', ['profit_growth_yoy LTE 15']], ['without pledge', ['promoter_pledge LTE 0']], ['without debt', ['debt_to_equity LTE 0.05']], ['no debt, ROE above 20', ['debt_to_equity LTE 0.05', 'roe GT 20']],
  ['not low debt', [], 1], ['ROE not 20', [], 1], ['ROE not between 10 and 20', [], 1], ['not profitable companies', [], 1], ['non-profitable companies', [], 1], ['not debt free', [], 1], ["ROE isn't not above 20", [], 1], ['excluding banks, ROE above 20', ['roe GT 20'], 1],
  ['excluding small caps', [], 1], ['not the highest ROE', [], 1], ['ROE above 20 not counting last year', [], 1],
];
describe('negation', () => {
  for (const [text, expected, missed = 0] of NEGATED) it(text, () => {
    const r = run(text);
    assert.deepEqual([...r.filters].sort(), [...expected].sort());
    assert.equal(r.notUnderstood.length, missed, JSON.stringify(r.notUnderstood));
  });
  it('does not take an excluded country for a chosen one', () => assert.equal(run('excluding Indian companies, ROE above 20').query.country, 'ALL'));
});
describe('amounts and markets', () => {
  const at = (text: string, market?: 'IN' | 'US' | 'ALL') => { const r = parseScreenByRules(text, market); return [r.query.country, r.query.filters.length, r.notUnderstood.length]; };
  it('looks for accounts in the currency of the amount, in both markets, and says so', () => {
    const r = parseScreenByRules('revenue above ₹1,00,000 crore');
    assert.deepEqual(r.understood, ['Revenue above ₹1,00,000 crore', 'Only companies whose accounts are in rupees, because the amount is in rupees']);
    assert.deepEqual(at('revenue above $5bn'), ['ALL', 1, 0]);
    assert.equal(parseScreenByRules('revenue above $5bn').query.currency, 'USD');
    // Infosys is one: an Indian company with accounts in dollars.
    const india = parseScreenByRules('Indian companies with revenue above $5bn').query;
    assert.deepEqual([india.country, india.currency, india.filters.length], ['IN', 'USD', 1]);
  });
  it('keeps the market already chosen', () => {
    assert.deepEqual(at('ROE above 20', 'US'), ['US', 1, 0]);
    assert.deepEqual(at('revenue above 5 billion', 'US'), ['US', 1, 0]);
    assert.deepEqual(at('Indian companies with ROE above 20', 'US'), ['IN', 1, 0]);
  });
  it('asks instead of guessing a currency, and never converts', () => {
    assert.match(parseScreenByRules('revenue above 5 billion').notUnderstood[0], /say ₹ or \$/);
    assert.deepEqual(at('US companies with revenue above 500 crore'), ['US', 0, 1]);
    assert.deepEqual(at('revenue above $5bn and market cap above 500 crore'), ['ALL', 0, 2]);
    assert.deepEqual(at('small caps', 'US'), ['US', 0, 1]);
    assert.deepEqual(at('highest revenue'), ['ALL', 0, 1]);
  });
  it('lets both markets share a zero', () => assert.deepEqual(at('cash generating companies'), ['ALL', 1, 0]));
});

describe('screen rules', () => {
  it('says which default a vague word was given', () => {
    assert.ok(run('low debt companies growing profit over 15%').understood.includes('Low debt: debt to equity of 0.5 or less. You can change this.'));
    for (const t of ['cash generating companies', 'high ROCE', 'consistent growth', 'low pledge', 'smallcap stocks', 'banks with low bad loans']) assert.ok(run(t).understood.some((u) => u.endsWith('You can change this.')), t);
  });
  it('lets a number win over a vague word', () => assert.deepEqual(run('low debt to equity below 0.2').filters, ['debt_to_equity LT 0.2']));
  it('reads country and sorting', () => {
    const r = run('Indian companies with highest ROCE');
    assert.equal(r.query.country, 'IN');
    assert.deepEqual(r.query.sort, { metricKey: 'roce', direction: 'desc' });
    assert.equal(run('US stocks with ROE above 15%').query.country, 'US');
  });
  it('explains what it could not read', () => {
    assert.match(run('fast growing companies').notUnderstood[0], /say what should grow/);
    assert.match(run('ROCE').notUnderstood[0], /add a number/);
    assert.match(run('ROCE above 20% and honest management').notUnderstood[0], /honest management/);
  });
  it('keeps units honest', () => assert.deepEqual(run('debt to equity below 50%').filters, ['debt_to_equity LT 0.5']));
});
