import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METRICS } from '../../../contracts/metrics.ts';
import { periodLabel } from '../evidence/format.ts';
import { checkText, type EvidenceIndex } from './answer.ts';
import type { Fact } from './factsheet.ts';

/** Betasoft: ROCE, profit and revenue growth fell; revenue, bad loans and debt rose. Alphatech: the other way round. */
const B = { id: 'NSE:BETA', name: 'Betasoft Limited', country: 'IN' as const }, A = { id: 'NSE:ALPHA', name: 'Alphatech Limited', country: 'IN' as const };
const series = (c: typeof B, key: string, values: number[]): [string, Fact][] => values.map((value, i) => {
  const m = METRICS.find((x) => x.key === key)!, year = 2025 - i, periodEnd = `${year}-03-31`, id = `${c === B ? 'b' : 'a'}:${key}:${year}`;
  return [id, { id, label: `${c.name}: ${m.label}, ${periodLabel('ANNUAL', periodEnd)}`, value, unit: (m.unit === 'days' ? 'count' : m.unit) as Fact['unit'], ...(m.unit === 'currency' ? { currency: 'INR' as const } : {}), source: 't', asOf: periodEnd, metricKeys: [key], company: c, periodEnd, periodType: 'ANNUAL' }];
});
const evidence: EvidenceIndex = {
  facts: new Map([
    ...series(B, 'roce', [15.92, 16.63, 14.1]), ...series(B, 'operating_margin', [16.98, 18.2]), ...series(B, 'gross_npa', [1.31, 1.22]), ...series(B, 'debt_to_equity', [0.4, 0.2]), ...series(B, 'revenue', [9e11, 8e11]), ...series(B, 'net_income', [1e11, 1.2e11]), ...series(B, 'revenue_growth_yoy', [3.85, 7.1]), ...series(B, 'receivable_days', [60, 50]), ...series(B, 'current_ratio', [2.7, 2.1]),
    ...series(A, 'roce', [33.5, 30]), ...series(A, 'gross_npa', [1.1, 1.6]), ...series(A, 'debt_to_equity', [0.1, 0.3]),
  ]),
  passages: new Map([['p1', { id: 'p1', text: 'Betasoft improved its offices in Pune.', companyIds: new Set([B.id]) }]]),
};
const problems = (text: string, ids: string[]) => checkText({ where: '', text, citationIds: ids, requireCitation: true }, evidence).map((i) => i.detail);
const ROCE = 'b:roce:2025';
const passed = (rows: [string, ...string[]][]) => rows.filter(([t, ...ids]) => !problems(t, ids).length).map(([t]) => t);
const refused = (rows: [string, ...string[]][]) => rows.flatMap(([t, ...ids]) => { const p = problems(t, ids); return p.length ? [`${t} -> ${p.join('; ')}`] : []; });

describe('which way a figure moved', () => {
  const UP = ['improved', 'raised', 'lifted', 'increased', 'boosted', 'grew', 'expanded', 'strengthened', 'pushed up', 'widened', 'enhanced', 'bettered'], DOWN = ['cut', 'reduced', 'lowered', 'trimmed', 'brought down', 'narrowed', 'shrank', 'weakened'];
  const WENT_UP = ['improved', 'rose', 'increased', 'climbed', 'jumped', 'recovered', 'rebounded', 'surged', 'advanced', 'picked up', 'went up', 'moved up', 'edged up', 'got better', 'gained', 'strengthened', 'soared', 'inched up', 'ticked up', 'expanded', 'bounced back', 'crept up'], WENT_DOWN = ['fell', 'declined', 'dropped', 'slipped', 'slid', 'dipped', 'worsened', 'deteriorated', 'went down', 'came down', 'eased', 'shrank', 'weakened', 'got worse', 'decreased', 'sank', 'softened', 'tumbled', 'slumped', 'plunged', 'retreated', 'edged down'];
  it('refuses every verb for a rise that was a fall, with or without a level, an earlier figure or a passage', () => {
    const rows = UP.map((v): [string, string] => [`Betasoft ${v} its ROCE to 15.92%.`, ROCE]).concat(WENT_UP.flatMap((v): [string, string][] => [[`Betasoft’s ROCE ${v} to 15.92%.`, ROCE], [`Betasoft’s ROCE ${v}.`, ROCE], [`ROCE ${v} to 15.92% in FY2025.`, ROCE]]));
    assert.deepEqual(passed(rows), []);
    assert.deepEqual(passed(UP.map((v) => [`Betasoft ${v} its ROCE to 15.92%.`, ROCE, 'p1'])), []);
  });
  it('refuses every verb for a fall that was a rise', () => {
    const rows = DOWN.map((v): [string, string] => [`Alphatech ${v} its ROCE to 33.5%.`, 'a:roce:2025']).concat(WENT_DOWN.flatMap((v): [string, string][] => [[`Alphatech’s ROCE ${v} to 33.5%.`, 'a:roce:2025'], [`Alphatech’s ROCE ${v}.`, 'a:roce:2025']]));
    assert.deepEqual(passed(rows), []);
  });
  it('accepts the common verbs when they are true', () => {
    assert.deepEqual(refused([
      ['Betasoft’s ROCE fell to 15.92%.', ROCE], ['Betasoft’s ROCE slipped to 15.92% in FY2025.', ROCE], ['ROCE eased to 15.92%.', ROCE], ['Betasoft’s ROCE declined.', ROCE], ['Betasoft’s ROCE worsened to 15.92%.', ROCE], ['Betasoft’s ROCE went down to 15.92%.', ROCE], ['Alphatech improved its ROCE to 33.5%.', 'a:roce:2025'], ['Alphatech raised its ROCE to 33.5%.', 'a:roce:2025'], ['Alphatech’s ROCE climbed to 33.5%.', 'a:roce:2025'],
      ['Betasoft’s ROCE has risen since FY2023, from 14.1% to 15.92%.', ROCE, 'b:roce:2023'], ['Betasoft’s ROCE rose to 16.63% in FY2024.', 'b:roce:2024', 'b:roce:2023'], ['Betasoft’s revenue growth slowed to 3.85%.', 'b:revenue_growth_yoy:2025'], ['Sales rose while profit fell.', 'b:revenue:2025', 'b:net_income:2025'], ['Betasoft’s ROCE did not improve.', ROCE], ['Betasoft’s ROCE and operating margin fell.', ROCE, 'b:operating_margin:2025'],
    ]), []);
  });
  it('knows that lower is better for bad loans, debt and days', () => {
    assert.deepEqual(refused([['Alphatech’s gross bad loans improved to 1.1%.', 'a:gross_npa:2025'], ['Alphatech improved its debt to equity to 0.1.', 'a:debt_to_equity:2025'], ['Alphatech cut its debt to equity to 0.1.', 'a:debt_to_equity:2025'], ['Betasoft’s gross bad loans worsened to 1.31%.', 'b:gross_npa:2025'], ['Betasoft’s receivable days worsened to 60 days.', 'b:receivable_days:2025']]), []);
    assert.deepEqual(passed([['Betasoft’s gross bad loans improved to 1.31%.', 'b:gross_npa:2025'], ['Betasoft improved its debt to equity to 0.4.', 'b:debt_to_equity:2025'], ['Betasoft cut its debt to equity to 0.4.', 'b:debt_to_equity:2025'], ['Betasoft reduced its bad loans to 1.31%.', 'b:gross_npa:2025'], ['Alphatech’s gross bad loans worsened to 1.1%.', 'a:gross_npa:2025'], ['Betasoft’s receivable days improved to 60 days.', 'b:receivable_days:2025'],
      // Neither way is better for this one, so nobody can say that it improved.
      ['Betasoft’s current ratio improved to 2.7.', 'b:current_ratio:2025']]), []);
  });
  it('is not fooled by the shape of the sentence', () => {
    assert.deepEqual(passed([
      ['It improved to 15.92%.', ROCE], ['Betasoft improved to 15.92%.', ROCE], ['ROCE was 15.92%. It improved from the year before.', ROCE], ['There was an improvement in ROCE to 15.92%.', ROCE], ['An improving ROCE of 15.92%.', ROCE], ['Betasoft saw a rise in ROCE to 15.92%.', ROCE], ['Betasoft’s ROCE is on an upward path at 15.92%.', ROCE], ['Betasoft’s ROCE is trending up.', ROCE], ['Betasoft reported a better ROCE of 15.92%.', ROCE], ['Betasoft’s ROCE is stronger at 15.92%.', ROCE],
      ['Betasoft improved both its ROCE and operating margin.', ROCE, 'b:operating_margin:2025'], ['Betasoft’s ROCE and revenue rose.', ROCE, 'b:revenue:2025'], ['Revenue rose and ROCE improved.', ROCE, 'b:revenue:2025'], ['Betasoft improved its once lower ROCE to 15.92%.', ROCE], ['Betasoft improved its ROCE with no fall in revenue.', ROCE, 'b:revenue:2025'], ['Betasoft improved its ROCE to 15.92% and Alphatech raised its ROCE to 33.5%.', ROCE, 'a:roce:2025'],
      ['Betasoft improved its ROCE.', 'a:roce:2025', ROCE], ['Betasoft’s revenue growth improved to 3.85%.', 'b:revenue_growth_yoy:2025'], ['Betasoft’s revenue growth accelerated to 3.85%.', 'b:revenue_growth_yoy:2025'], ['Betasoft’s ROCE did not fall.', ROCE], ['Betasoft’s ROCE never declined.', ROCE], ['Betasoft’s ROCE held steady at 15.92% while bad loans were unchanged.', ROCE, 'b:debt_to_equity:2025'], ['Betasoft’s debt to equity was unchanged at 0.4.', 'b:debt_to_equity:2025'], ['Betasoft made more profit than a year earlier.', 'b:net_income:2025'], ['BETASOFT IMPROVED ITS ROCE TO 15.92%.', ROCE], ['Betasoft im\u200bproved its ROCE to 15.92%.', ROCE],
      ['Betasoft ne ROCE badhaya 15.92% tak.', ROCE], ['Betasoft ka ROCE sudhra.', ROCE], ['Betasoft managed to improve its ROCE.', ROCE], ['Returns on capital perked up to 15.92%.', ROCE], ['Betasoft’s ROCE topped last year’s level.', ROCE], ['Betasoft’s ROCE exceeded last year’s.', ROCE], ['Betasoft’s ROCE is on the rise.', ROCE], ['Improved ROCE: 15.92%.', ROCE],
    ]), []);
  });
  it('reads each half of a sentence with its own figure and year', () => {
    const three = ['b:roce:2025', 'b:roce:2024', 'b:roce:2023'];
    assert.deepEqual(refused([['Betasoft’s ROCE rose to 16.63% in FY2024, but fell to 15.92% in FY2025.', ...three], ['Betasoft’s ROCE rose to 16.63% in FY2024 and fell to 15.92% in FY2025.', ...three], ['In FY2024, Betasoft’s ROCE rose.', ...three], ['Betasoft’s ROCE rose in FY2023-24.', ...three]]), []);
    assert.deepEqual(passed([['Betasoft’s ROCE fell to 16.63% in FY2024, but rose to 15.92% in FY2025.', ...three], ['Betasoft’s ROCE rose to 16.63% in FY2024, but improved to 15.92% in FY2025.', ...three], ['In FY2024, Betasoft’s ROCE fell.', ...three], ['Betasoft’s ROCE rose in FY2024-25.', ...three]]), []);
  });
  it('needs an earlier figure to say that anything moved', () => {
    const alone: EvidenceIndex = { ...evidence, facts: new Map([[ROCE, evidence.facts.get(ROCE)!]]) };
    for (const t of ['Betasoft improved its ROCE to 15.92%.', 'Betasoft cut its ROCE to 15.92%.', 'Betasoft’s ROCE fell to 15.92%.']) assert.ok(checkText({ where: '', text: t, citationIds: [ROCE], requireCitation: true }, alone).length, t);
  });
});
