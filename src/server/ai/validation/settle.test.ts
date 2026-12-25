import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Answer } from '../../../contracts/copilot.ts';
import { METRICS } from '../../../contracts/metrics.ts';
import { periodLabel } from '../evidence/format.ts';
import { blockKey, cleanUncited, validateAnswer, type EvidenceIndex } from './answer.ts';
import { companyFinder } from './binding.ts';
import { withoutDefinitions, withoutDenial } from './explain.ts';
import type { Fact } from './factsheet.ts';
import { leadWithNewest, movedToGaps, settle } from './settle.ts';

const B = { id: 'NSE:BETA', name: 'Betasoft Limited', country: 'IN' as const }, H = { id: 'NSE:HB', name: 'Homebank Limited', country: 'IN' as const };
const series = (c: typeof B, key: string, values: (number | null)[]): [string, Fact][] => values.map((value, i) => {
  const m = METRICS.find((x) => x.key === key)!, periodEnd = `${2025 - i}-03-31`, id = `${c.id}:${key}:${2025 - i}`;
  return [id, { id, label: `${c.name}: ${m.label}, ${periodLabel('ANNUAL', periodEnd)}`, value, unit: m.unit as Fact['unit'], ...(m.unit === 'currency' ? { currency: 'INR' as const } : {}), source: 't', asOf: periodEnd, metricKeys: [key], company: c, periodEnd, periodType: 'ANNUAL' as const }];
});
const evidence: EvidenceIndex = { facts: new Map([...series(B, 'operating_margin', [21.12, 20.66]), ...series(B, 'net_income', [1e11, 9e10]), ...series(H, 'nim', [null]), ...series(H, 'gross_npa', [1.31, 1.22])]), passages: new Map(), companies: new Map([[B.id, B], [H.id, H]]) };
const OM = 'NSE:BETA:operating_margin:2025', OM4 = 'NSE:BETA:operating_margin:2024', NIM = 'NSE:HB:nim:2025';
const answer = (text: string, citationIds: string[]): Answer => ({ headline: text, headlineCitationIds: citationIds, sections: [{ title: 'Growth and profit', blocks: [{ text: `${text} It is so.`, citationIds }] }], gaps: [], followUps: [] });
const settled = (a: Answer) => { const s = settle(a, evidence, new Set(validateAnswer(a, evidence).issues.map((i) => i.where)), blockKey); return s; };

describe('a true figure in words that cannot be checked', () => {
  it('is said again by our own code', () => {
    const s = settled(answer('Betasoft’s operating margin marked a splendid 21.12%.', [OM, OM4]));
    assert.equal(s.headline, 'Betasoft’s operating margin was 21.12% in the year to 31 March 2025.');
    assert.equal(validateAnswer(s, evidence).ok, true);
  });
  it('is not made of a sentence that has no true figure in it', () => {
    for (const text of ['Betasoft’s operating margin will reach 30%.', 'Betasoft is a splendid company.', 'Betasoft’s operating margin was 45%.']) assert.equal(settled(answer(text, [OM])).headline, text);
  });
  it('is said to be missing when we looked and there is none, and given when we do have it', () => {
    assert.equal(settled(answer('Homebank’s net interest margin is marked as not available, so nobody can judge it.', [NIM])).headline, 'Homebank’s net interest margin is not available.');
    assert.match(settled(answer('Homebank’s gross bad loans are sadly not in the sources.', [NIM])).headline, /gross bad loans were 1\.31%/);
  });
});
describe('a word for a move', () => {
  const check = (t: string) => validateAnswer({ ...answer(t, [OM, OM4]), sections: [{ title: 'Cash', blocks: [{ text: t, citationIds: [OM, OM4] }] }] }, evidence).ok;
  it('is compared with the figures and is no claim of its own', () => {
    assert.ok(check('Betasoft’s operating margin climbed to 21.12%.'));
    assert.ok(!check('Betasoft’s operating margin shrank to 21.12%.'));
    assert.ok(!check('Betasoft’s operating margin climbed to 21.12% on export orders.'));
  });
});
describe('the first sentence', () => {
  const old = answer('Betasoft’s operating margin was 20.66% in the year to 31 March 2024.', [OM4]);
  it('gives the newest figure we looked up', () => assert.match(leadWithNewest(old, evidence, 'What was the margin last year?').headline, /21\.12%.*2025/));
  it('stays when another year was asked for', () => assert.equal(leadWithNewest(old, evidence, 'What was the margin in FY2024?'), old));
});
describe('words that are taken out before the check', () => {
  const find = companyFinder([B, H]);
  it('are what the model says a measure means', () => {
    assert.equal(withoutDefinitions('Betasoft’s operating margin (profit before tax as a share of revenue) was 21.12%.', find), 'Betasoft’s operating margin was 21.12%.');
    assert.equal(withoutDefinitions('Operating margin, which is profit as a share of sales, was 21.12%.', find), 'Operating margin was 21.12%.');
    assert.equal(withoutDefinitions('Net margin means profit divided by revenue. It was 11%.', find), 'It was 11%.');
    for (const t of ['Betasoft’s operating margin (up from 20.66%) was 21.12%.', 'Operating margin is falling at Betasoft.', 'Net profit, the best since 2020, rose.']) assert.equal(withoutDefinitions(t, find), t);
  });
  it('are a wrong figure of the question that is denied, and never one that is claimed', () => {
    const facts = [evidence.facts.get(OM)!];
    assert.equal(withoutDenial('Betasoft’s operating margin was 21.12%, not 45%.', 'Was it 45%?', facts), 'Betasoft’s operating margin was 21.12%.');
    for (const t of ['Betasoft’s operating margin was 45%.', 'Betasoft’s operating margin was 45%, not 21.12%.', 'It was 21.12%, not 30%.']) assert.equal(withoutDenial(t, 'Was it 45%?', facts), t);
  });
});
describe('what is missing', () => {
  const gaps = (list: string[], question: string) => cleanUncited({ headline: '', headlineCitationIds: [], sections: [], gaps: list, followUps: [] }, evidence, question).gaps;
  it('is shown when it was asked for and true, also with its year', () => {
    assert.deepEqual(gaps(['Net profit for Betasoft for FY2026 is not in the sources.'], 'What was the profit in FY2026?'), ['Not in the sources we have: net profit for Betasoft for FY2026.']);
    assert.deepEqual(gaps(['Net interest margin for Homebank is not in the sources.'], 'What is the NIM?'), ['Not in the sources we have: net interest margin for Homebank.']);
  });
  it('is left out when nobody asked, or when we have it', () => {
    assert.deepEqual(gaps(['Revenue by region is not in the sources.', 'Net profit for Betasoft in FY2025 is not in the sources.', 'Operating margin for Betasoft is not in the sources.'], 'What was the profit and margin of Betasoft?'), []);
  });
  it('moves out of the answer when it has no source', () => {
    const a = movedToGaps({ ...answer('Betasoft’s operating margin was 21.12%.', [OM]), sections: [{ title: 'Cash', blocks: [{ text: 'The quarterly net profit of Betasoft is not in the sources.', citationIds: [] }] }] }, evidence);
    assert.deepEqual([a.sections, a.gaps], [[], ['Quarterly net profit for Betasoft is not in the sources.']]);
  });
});
