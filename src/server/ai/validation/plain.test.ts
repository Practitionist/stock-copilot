import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METRICS } from '../../../contracts/metrics.ts';
import { periodLabel } from '../evidence/format.ts';
import { checkText, type EvidenceIndex } from './answer.ts';
import type { Fact } from './factsheet.ts';
import { readPlainly } from './plain.ts';

const B = { id: 'NSE:BETA', name: 'Betasoft Limited', country: 'IN' as const }, G = { id: 'NSE:GAMMA', name: 'Gammasoft Limited', country: 'IN' as const };
const series = (c: typeof B, key: string, values: number[]): [string, Fact][] => values.map((value, i) => {
  const m = METRICS.find((x) => x.key === key)!, periodEnd = `${2025 - i}-03-31`, id = `${c === B ? 'b' : 'g'}:${key}:${2025 - i}`;
  return [id, { id, label: `${c.name}: ${m.label}, ${periodLabel('ANNUAL', periodEnd)}`, value, unit: m.unit as Fact['unit'], source: 't', asOf: periodEnd, metricKeys: [key], company: c, periodEnd, periodType: 'ANNUAL' as const }];
});
const evidence: EvidenceIndex = {
  facts: new Map([
    ...series(B, 'net_margin', [11, 15]), ...series(B, 'operating_margin', [17, 19]), ...series(B, 'gross_margin', [30, 29]), ...series(B, 'roce', [15.92, 18]), ...series(B, 'roe', [13, 14]), ...series(B, 'debt_to_equity', [0.14, 0.07]), ...series(B, 'gross_npa', [1.31, 1.22]),
    ...series(G, 'net_margin', [-4, 2]), ...series(G, 'operating_margin', [8, 9]),
  ]),
  passages: new Map([['p1', { id: 'p1', text: 'Betasoft keeps 40 paise of each rupee of sales from exports.', companyIds: new Set([B.id]) }]]),
};
const problems = (text: string, ids: string[]) => checkText({ where: '', text, citationIds: ids, requireCitation: true }, evidence).map((i) => i.detail);
const passed = (rows: [string, ...string[]][]) => rows.filter(([t, ...ids]) => !problems(t, ids).length).map(([t]) => t);
const refused = (rows: [string, ...string[]][]) => rows.flatMap(([t, ...ids]) => { const p = problems(t, ids); return p.length ? [`${t} -> ${p.join('; ')}`] : []; });
const NM = 'b:net_margin:2025', OM = 'b:operating_margin:2025', DE = 'b:debt_to_equity:2025', NPA = 'b:gross_npa:2025', ROCE = 'b:roce:2025';

describe('a ratio said in rupees or in shares', () => {
  it('is accepted when the cited figure is that ratio', () => {
    assert.deepEqual(refused([
      ['Betasoft kept 11% of its sales as profit in FY2025.', NM], ['Of every ₹100 of sales, ₹11 was profit.', NM], ['Of every ₹100 of sales, 11% was profit.', NM], ['Betasoft keeps 11 paise of each rupee of sales as profit.', NM], ['11% of sales was left as profit after all costs.', NM], ['Betasoft kept ₹11 of every ₹100 of sales after all costs in FY2025.', NM],
      ['17% of sales was left as profit after running costs.', OM], ['Betasoft kept ₹17 of every ₹100 of sales as operating profit in FY2025.', OM], ['Betasoft kept 30% of its sales as gross profit.', 'b:gross_margin:2025'],
      ['Betasoft kept 11% of its sales as profit in FY2025, against 15% in FY2024.', NM, 'b:net_margin:2024'], ['Betasoft kept 15% of its sales as profit in FY2024.', 'b:net_margin:2024'],
      ['Betasoft earned ₹16 on every ₹100 of capital.', ROCE], ['Betasoft earned ₹15.92 on every ₹100 of capital in FY2025.', ROCE], ['Betasoft owes 14 paise for each rupee of its own money.', DE], ['₹1.31 of every ₹100 lent was a bad loan.', NPA], ['Of every ₹100 lent, ₹1.31 had gone bad in FY2025.', NPA],
      ['Gammasoft lost ₹4 on every ₹100 of sales.', 'g:net_margin:2025'],
    ]), []);
  });
  it('is refused with a wrong figure, company, year, sign, size or measure', () => {
    assert.deepEqual(passed([
      ['Betasoft kept 12% of its sales as profit in FY2025.', NM], ['Of every ₹100 of sales, ₹21 was profit.', NM], ['Gammasoft kept 11% of its sales as profit in FY2025.', NM], ['Betasoft kept 11% of its sales as profit in FY2024.', NM, 'b:net_margin:2024'], ['Betasoft kept 11% of its sales as profit in FY2023.', NM],
      ['Betasoft kept 17% of its sales as profit in FY2025.', OM], ['Betasoft kept 11% of its sales as operating profit.', NM], ['Betasoft kept 11% of its sales as profit after running costs.', NM], ['17% of sales was left after all costs.', OM], ['Betasoft kept 30% of its sales as profit.', 'b:gross_margin:2025'],
      ['Betasoft kept 11 paise of every ₹100 of sales as profit.', NM], ['Betasoft kept ₹11 of each rupee of sales as profit.', NM], ['Betasoft kept ₹11 crore of every ₹100 of sales as profit.', NM], ['Gammasoft kept ₹4 of every ₹100 of sales as profit.', 'g:net_margin:2025'], ['Betasoft lost ₹11 on every ₹100 of sales.', NM],
      ['Betasoft kept 11% of its sales as profit before tax.', NM], ['Betasoft did not keep 11% of its sales as profit.', NM], ['Betasoft spent 11% of its sales.', NM], ['Betasoft kept 11% of its sales in Europe as profit.', NM], ['Betasoft kept 11% of its sales as profit because costs fell.', NM], ['Betasoft kept 11% of its sales as profit in FY2025, up from the year before.', NM],
      ['Betasoft earned ₹16 on every ₹100 of its own money.', ROCE], ['Betasoft earned ₹13 on every ₹100 of capital.', 'b:roe:2025'], ['Betasoft owes ₹14 for each rupee of its own money.', DE], ['Betasoft earned 14 paise for each rupee of its own money.', DE], ['₹1.31 of every ₹100 lent was written off.', NPA], ['₹1.31 of every ₹100 lent was a bad loan after provisions.', NPA], ['₹1.31 of every ₹100 of sales was a bad loan.', NPA],
    ]), []);
  });
  it('is left as it is written when a passage says it', () => {
    assert.deepEqual(refused([['Betasoft keeps 40 paise of each rupee of sales from exports.', 'p1']]), []);
  });
  it('is only read when nothing in it is in doubt', () => {
    for (const t of ['Net margin was 11% in FY2025.', 'Revenue was 11% of the total.', 'Betasoft kept 11% of its sales as profit and owes 14 paise for each rupee of its own money.', 'The bank held 34% of deposits in savings accounts.']) assert.equal(readPlainly(t), t);
    assert.match(readPlainly('Betasoft owes 14 paise for each rupee of its own money.'), /debt to equity 0\.14/);
  });
});
