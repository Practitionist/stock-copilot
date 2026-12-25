import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METRICS } from '../../../contracts/metrics.ts';
import { periodLabel } from '../evidence/format.ts';
import { checkText, type EvidenceIndex } from './answer.ts';
import type { Fact } from './factsheet.ts';
import { settle } from './settle.ts';

/** Five made-up banks. Alpha and Beta tie on net bad loans. */
const NAMES = { a: 'Alpha Bank Limited', b: 'Beta Bank Limited', c: 'Gamma Bank Limited', d: 'Delta Bank Limited', e: 'Sigma Bank Limited' } as const;
type Who = keyof typeof NAMES;
const VALUES: Record<string, Record<Who, number>> = { gross_npa: { a: 1.15, b: 1.2, c: 1.45, d: 2.6, e: 3.43 }, net_npa: { a: 0.39, b: 0.39, c: 0.25, d: 0.5, e: 1 }, nim: { a: 3.5, b: 4.6, c: 5.91, d: 4.1, e: 3.74 } };
const fact = (who: Who, key: string, value: number, year: number): [string, Fact] => {
  const m = METRICS.find((x) => x.key === key)!, id = `${who}:${key}:${year}`, periodEnd = `${year}-03-31`;
  return [id, { id, label: `${NAMES[who]}: ${m.label}, ${periodLabel('ANNUAL', periodEnd)}`, value, unit: 'percent', source: 't', asOf: periodEnd, metricKeys: [key], company: { id: `NSE:${who.toUpperCase()}`, name: NAMES[who], country: 'IN' }, periodEnd, periodType: 'ANNUAL' }];
};
const evidence: EvidenceIndex = { passages: new Map(), facts: new Map([
  ...Object.entries(VALUES).flatMap(([key, by]) => (Object.entries(by) as [Who, number][]).map(([w, v]) => fact(w, key, v, 2026))),
  fact('a', 'gross_npa', 1.33, 2025), fact('b', 'gross_npa', 1.2, 2025),
]) };
const problems = (text: string, ids: string[]) => { for (const id of ids) assert.ok(evidence.facts.has(id), id); return checkText({ where: '', text, citationIds: ids, requireCitation: true }, evidence).map((i) => i.detail); };
const G = ['a:gross_npa:2026', 'e:gross_npa:2026'], N = ['a:nim:2026', 'c:nim:2026'];

describe('a place among several companies', () => {
  it('is accepted when all the figures say so', () => {
    const rows: [string, string[]][] = [
      ['Alpha Bank had the lowest gross NPA of the five banks, at 1.15%.', G], ['Alpha Bank has the lowest gross NPA among the five private sector banks compared.', G],
      ['Of the five banks, Alpha Bank had the lowest gross NPA in FY2026, at 1.15%.', G], ['The lowest gross NPA of the five banks was at Alpha Bank, at 1.15%.', G],
      ['Alpha Bank had the lowest gross NPA of the five banks, at 1.15%, and Sigma Bank the highest, at 3.43%.', G], ['Alpha Bank’s gross NPA of 1.15% was the lowest of the five banks.', G],
      ['Beta Bank had the second-lowest gross NPA of the five banks, at 1.2%.', ['b:gross_npa:2026']], ['Gamma Bank had the third highest gross NPA of the five.', ['c:gross_npa:2026']],
      ['Gamma Bank had the highest net interest margin of the five banks, at 5.91%, while Alpha Bank had the lowest, at 3.5%.', N], ['Alpha Bank had the lowest NIM among the five banks.', N],
      ['Gamma Bank had the lowest net NPA of the five banks, at 0.25%.', ['c:net_npa:2026']],
      ['Alpha Bank had the lowest gross NPA and the lowest NIM of the five banks.', [...G, ...N]],
    ];
    assert.deepEqual(rows.flatMap(([t, ids]) => { const p = problems(t, ids); return p.length ? [`${t} -> ${p.join('; ')}`] : []; }), []);
  });
  it('is refused when it is false, unclear, or says more', () => {
    const rows: [string, string[]][] = [
      ['Sigma Bank had the lowest gross NPA of the five banks.', G], ['Alpha Bank had the highest gross NPA of the five banks.', G], ['Beta Bank had the lowest gross NPA of the five banks, at 1.2%.', ['b:gross_npa:2026']],
      ['Beta Bank had the third lowest gross NPA of the five banks.', ['b:gross_npa:2026']], ['Sigma Bank had the lowest gross NPA of the five banks, at 3.43%, and Alpha Bank the highest, at 1.15%.', G],
      ['Alpha Bank had the lowest gross NPA of the five banks, at 3.43%.', G], ['Alpha Bank had the highest NIM of the five banks.', N], ['Alpha Bank had the lowest gross NPA and the highest NIM of the five banks.', [...G, ...N]],
      // Among how many: missing, wrong, or everyone.
      ['Alpha Bank has the lowest gross NPA.', G], ['Alpha Bank had the lowest gross NPA of the seven banks.', G], ['Alpha Bank has the lowest gross NPA of all banks in India.', G], ['Alpha Bank has the lowest gross NPA in the industry.', G],
      // A tie has no single winner, one year has two figures only, and "bad loans" is two measures.
      ['Alpha Bank had the second lowest net NPA of the five banks.', ['a:net_npa:2026']], ['Beta Bank had the lowest gross NPA of the five banks in FY2025.', ['b:gross_npa:2025']], ['Alpha Bank had the lowest bad loans of the five banks.', G],
      // Not cited, judged, denied, a reason, advice, a forecast.
      ['Beta Bank had the second lowest gross NPA of the five banks.', G], ['Alpha Bank is the best of the five banks.', G], ['Alpha Bank does not have the lowest gross NPA of the five banks.', G], ['Alpha Bank had the lowest gross NPA of the five banks because it lends with care.', G],
      ['Alpha Bank had the lowest gross NPA of the five banks, so it is the one to own.', G], ['Alpha Bank will have the lowest gross NPA of the five banks.', G], ['Alpha Bank had the lowest gross NPA of the five banks and the safest loans.', G],
      ['Alpha Bank’s gross NPA is at its lowest in six years.', G],
    ];
    assert.deepEqual(rows.flatMap(([t, ids]) => (problems(t, ids).length ? [] : [t])), []);
  });
});

it('says a place in our own words when the model’s cannot be checked', () => {
  const said = (text: string, id: string) => settle({ headline: text, headlineCitationIds: [id], sections: [{ title: 'Key figures', blocks: [{ text: 'Alpha Bank had the lowest gross NPA of the five banks, at 1.15%.', citationIds: ['a:gross_npa:2026'] }] }], gaps: [], followUps: [] }, evidence, new Set(['headline']), () => '').headline;
  assert.equal(said('Gamma Bank tops all lenders with the highest NIM anywhere, at 5.91%.', 'c:nim:2026'), 'Gamma Bank had the highest net interest margin of the five banks, at 5.91%.');
  assert.equal(said('Beta Bank has nearly the lowest gross NPA around, at 1.2%.', 'b:gross_npa:2026'), 'Beta Bank had the second lowest gross NPA of the five banks, at 1.2%.');
  // Two share this figure, so only the figure is said.
  assert.match(said('Alpha Bank has the lowest net NPA anywhere, at 0.39%.', 'a:net_npa:2026'), /^Alpha Bank’s net bad loans were 0.39% in the year/);
});
