import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METRICS } from '../../../contracts/metrics.ts';
import { periodLabel } from '../evidence/format.ts';
import { checkText, type EvidenceIndex } from './answer.ts';
import type { Fact } from './factsheet.ts';

/** Betasoft makes a profit and owes a little. Gammasoft makes a loss, owes nothing, and its sales shot up. */
const B = { id: 'NSE:BETA', name: 'Betasoft Limited', country: 'IN' as const }, G = { id: 'NSE:GAMMA', name: 'Gammasoft Limited', country: 'IN' as const };
const series = (c: typeof B, key: string, values: number[]): [string, Fact][] => values.map((value, i) => {
  const m = METRICS.find((x) => x.key === key)!, periodEnd = `${2025 - i}-03-31`, id = `${c === B ? 'b' : 'g'}:${key}:${2025 - i}`;
  return [id, { id, label: `${c.name}: ${m.label}, ${periodLabel('ANNUAL', periodEnd)}`, value, unit: m.unit as Fact['unit'], ...(m.unit === 'currency' ? { currency: 'INR' as const } : {}), source: 't', asOf: periodEnd, metricKeys: [key], company: c, periodEnd, periodType: 'ANNUAL' as const }];
});
const evidence: EvidenceIndex = {
  facts: new Map([
    ...series(B, 'net_income', [1e11, 1.2e11]), ...series(B, 'net_margin', [11, 15]), ...series(B, 'debt_to_equity', [0.14, 0.07]), ...series(B, 'gross_npa', [1.31, 1.22]), ...series(B, 'revenue', [9.1e11, 9e11]),
    ...series(G, 'net_income', [-5e8, 2e8]), ...series(G, 'net_margin', [-4, 2]), ...series(G, 'debt_to_equity', [0, 0.1]), ...series(G, 'revenue', [12e9, 8e9]), ...series(G, 'gross_npa', [1, 2]),
  ]),
  passages: new Map([['p1', { id: 'p1', text: 'The packaging unit made a loss in the year. Betasoft has no debt in its foreign branch.', companyIds: new Set([B.id]) }]]),
};
const problems = (text: string, ids: string[]) => checkText({ where: '', text, citationIds: ids, requireCitation: true }, evidence).map((i) => i.detail);
const passed = (rows: [string, ...string[]][]) => rows.filter(([t, ...ids]) => !problems(t, ids).length).map(([t]) => t);
const refused = (rows: [string, ...string[]][]) => rows.flatMap(([t, ...ids]) => { const p = problems(t, ids); return p.length ? [`${t} -> ${p.join('; ')}`] : []; });
const NI = 'b:net_income:2025', DE = 'b:debt_to_equity:2025';

describe('what a company is said to be, without a figure', () => {
  it('refuses a loss where the cited figure is a profit, and the other way round', () => {
    assert.deepEqual(passed([
      ['Betasoft made a loss in FY2025.', NI], ['Betasoft made a net loss.', 'b:net_margin:2025'], ['Betasoft reported a net loss of ₹10,000 crore.', NI], ['Betasoft is loss-making.', NI], ['Betasoft went into loss in FY2025.', NI], ['Betasoft is running at a loss.', NI], ['Betasoft is unprofitable.', NI], ['Betasoft is in the red.', NI], ['Betasoft posted losses in FY2025.', NI], ['Betasoft did not make a profit in FY2025.', NI], ['Betasoft made no profit in FY2025.', NI],
      ['Gammasoft made a profit in FY2025.', 'g:net_income:2025'], ['Gammasoft was profitable in FY2025.', 'g:net_income:2025'], ['Gammasoft did not make a loss.', 'g:net_income:2025'],
      ['Betasoft made a loss in FY2025.', NI, 'g:net_income:2025'],
    ]), []);
  });
  it('refuses the other ways to say it', () => {
    assert.deepEqual(passed([
      ['Betasoft lost money in FY2025.', NI], ['Betasoft is losing money.', NI], ['The net profit of Betasoft was negative in FY2025.', NI], ['Betasoft had a negative net margin.', 'b:net_margin:2025'], ['Betasoft earned nothing in FY2025.', NI], ['Betasoft made nothing in FY2025.', NI], ['The net loss of Betasoft was ₹10,000 crore in FY2025.', NI], ['The net profit of Betasoft was wiped out in FY2025.', NI], ['Betasoft’s profit vanished.', NI],
      ['The net margin of Gammasoft was 4% in FY2025.', 'g:net_margin:2025'],
      ['The net profit of Gammasoft was positive in FY2025.', 'g:net_income:2025'], ['Betasoft has no bad loans.', 'b:gross_npa:2025'], ['Betasoft has zero NPAs.', 'b:gross_npa:2025'],
      ['Betasoft has paid off its debt.', DE], ['Betasoft cleared all its debt in FY2025.', DE], ['Betasoft wiped out its borrowings.', DE], ['Betasoft repaid all of its debt.', DE],
      ['Both had the same net margin in FY2025.', 'b:net_margin:2025', 'g:net_margin:2025'], ['The net margin of Betasoft and Gammasoft was identical.', 'b:net_margin:2025', 'g:net_margin:2025'],
      ['The revenue of Betasoft was ₹91,000 crore in each quarter of FY2025.', 'b:revenue:2025'], ['Betasoft had quarterly revenue of ₹91,000 crore.', 'b:revenue:2025'], ['Betasoft earned ₹10,000 crore every quarter.', NI],
    ]), []);
  });
  it('refuses a loss, a failure to make a profit and no debt in other words', () => {
    assert.deepEqual(passed([
      ['Betasoft bled cash and ended the year with a loss.', NI], ['Betasoft failed to turn a profit in FY2025.', NI], ['Losses mounted at Betasoft in FY2025.', NI], ['Betasoft was unable to make a profit.', NI], ['Betasoft closed FY2025 with losses.', NI], ['Betasoft swung from a profit to a loss.', NI, 'b:net_income:2024'], ['Betasoft recovered from a loss in FY2024.', NI, 'b:net_income:2024'],
      ['Betasoft has zero leverage.', DE], ['Betasoft owes nothing to lenders.', DE], ['Betasoft owes lenders nothing.', DE], ['Betasoft has no leverage.', DE],
    ]), []);
    assert.deepEqual(refused([
      ['Gammasoft swung from a profit to a loss in FY2025.', 'g:net_income:2025', 'g:net_income:2024'], ['Gammasoft ended the year with a loss.', 'g:net_income:2025'], ['Gammasoft failed to make a profit in FY2025.', 'g:net_income:2025'], ['Gammasoft owes nothing to lenders.', 'g:debt_to_equity:2025'], ['Gammasoft has no leverage.', 'g:debt_to_equity:2025'], ['A lower profit is not a loss.', NI],
    ]), []);
  });
  it('refuses "no debt" where the cited figure shows some', () => {
    assert.deepEqual(passed([['Betasoft has no debt.', DE], ['Betasoft is debt free.', DE], ['Betasoft is debt-free.', DE], ['Betasoft has zero debt.', DE], ['Betasoft is free of debt.', DE], ['Betasoft has no borrowings.', DE], ['Betasoft runs without any debt.', DE], ['Gammasoft is not debt free.', 'g:debt_to_equity:2025']]), []);
  });
  it('refuses a dramatic word for a small move', () => {
    assert.deepEqual(passed([['Betasoft’s bad loans are exploding.', 'b:gross_npa:2025', 'b:gross_npa:2024'], ['Betasoft’s bad loans exploded to 1.31%.', 'b:gross_npa:2025'], ['Betasoft’s revenue soared to ₹91,000 crore.', 'b:revenue:2025'], ['Betasoft’s revenue skyrocketed.', 'b:revenue:2025'], ['Betasoft’s revenue plunged.', 'b:revenue:2025'], ['Betasoft’s bad loans ballooned in FY2025.', 'b:gross_npa:2025'], ['Betasoft’s net profit exploded.', NI]]), []);
  });
  it('accepts all of these when they are true', () => {
    assert.deepEqual(refused([
      ['Betasoft made a profit of ₹10,000 crore in FY2025.', NI], ['Betasoft was profitable in FY2025.', NI], ['Betasoft did not make a loss in FY2025.', NI], ['Betasoft’s net profit fell in FY2025, but it did not make a loss.', NI], ['Betasoft made no loss.', NI],
      ['Gammasoft made a loss in FY2025.', 'g:net_income:2025'], ['Gammasoft made a net loss of ₹50 crore in FY2025.', 'g:net_income:2025'], ['Gammasoft has no debt.', 'g:debt_to_equity:2025'], ['Betasoft is not debt free.', DE],
      ['Gammasoft’s revenue soared to ₹1,200 crore.', 'g:revenue:2025'], ['Gammasoft’s bad loans plunged to 1%.', 'g:gross_npa:2025'], ['Gammasoft made a profit in FY2024.', 'g:net_income:2024'], ['Gammasoft made a loss while Betasoft made a profit.', 'g:net_income:2025', NI],
      ['Gammasoft lost money in FY2025.', 'g:net_income:2025'], ['The net profit of Gammasoft was negative in FY2025.', 'g:net_income:2025'], ['Gammasoft had a negative net margin of -4%.', 'g:net_margin:2025'], ['The net loss of Gammasoft was ₹50 crore in FY2025.', 'g:net_income:2025'], ['Gammasoft paid off its debt in FY2025.', 'g:debt_to_equity:2025'], ['The net profit of Betasoft was positive.', NI],
      ['Net margin was 11% at Betasoft and -4% at Gammasoft in the same year.', 'b:net_margin:2025', 'g:net_margin:2025'],
      // Names of a figure, not claims.
      ['Debt to equity was 0.14 against the reported profit.', DE, NI], ['Betasoft’s net profit was ₹10,000 crore in FY2025, down from ₹12,000 crore.', NI, 'b:net_income:2024'], ['Betasoft has bad loans of 1.31%.', 'b:gross_npa:2025'], ['Net margin is the share of sales left as recorded profit: 11%.', 'b:net_margin:2025'],
      // Said by a report about a part of the company.
      ['The packaging unit made a loss in the year.', 'p1'], ['Betasoft has no debt in its foreign branch.', 'p1', DE],
    ]), []);
  });

  it('knows "made money" and "bad loans were nil"', () => {
    assert.deepEqual(passed([['Gammasoft made money in FY2025.', 'g:net_income:2025'], ['Betasoft did not make money in FY2025.', NI], ['Betasoft’s bad loans were nil in FY2025.', 'b:gross_npa:2025']]), []);
    assert.deepEqual(refused([['Betasoft made money in FY2025.', NI], ['Gammasoft did not make money in FY2025.', 'g:net_income:2025']]), []);
  });
});
