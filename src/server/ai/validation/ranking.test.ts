import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METRICS } from '../../../contracts/metrics.ts';
import { periodLabel } from '../evidence/format.ts';
import { checkText, type EvidenceIndex } from './answer.ts';
import type { Fact } from './factsheet.ts';
import { placeInWords, rankingLines } from './ranking.ts';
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
      ['Alpha Bank had the lowest gross NPA of the five banks in 2026, at 1.15%.', G], ['Alpha Bank has the lowest gross NPA among the five private sector banks compared in 2026.', G],
      ['Of the five banks, Alpha Bank had the lowest gross NPA in FY2026, at 1.15%.', G], ['The lowest gross NPA of the five banks in 2026 was at Alpha Bank, at 1.15%.', G],
      ['Alpha Bank had the lowest gross NPA of the five banks in 2026, at 1.15%, and Sigma Bank the highest, at 3.43%.', G], ['Alpha Bank’s gross NPA of 1.15% was the lowest of the five banks in 2026.', G],
      ['Beta Bank had the second-lowest gross NPA of the five banks in 2026, at 1.2%.', ['b:gross_npa:2026']], ['Gamma Bank had the third highest gross NPA of the five in 2026.', ['c:gross_npa:2026']],
      ['Gamma Bank had the highest net interest margin of the five banks in 2026, at 5.91%, while Alpha Bank had the lowest, at 3.5%.', N], ['Alpha Bank had the lowest NIM among the five banks in 2026.', N],
      ['Gamma Bank had the lowest net NPA of the five banks in 2026, at 0.25%.', ['c:net_npa:2026']],
      ['Alpha Bank had the lowest gross NPA and the lowest NIM of the five banks in 2026.', [...G, ...N]],
    ];
    assert.deepEqual(rows.flatMap(([t, ids]) => { const p = problems(t, ids); return p.length ? [`${t} -> ${p.join('; ')}`] : []; }), []);
  });
  it('is refused when it is false, unclear, or says more', () => {
    const rows: [string, string[]][] = [
      ['Sigma Bank had the lowest gross NPA of the five banks in 2026.', G], ['Alpha Bank had the highest gross NPA of the five banks in 2026.', G], ['Beta Bank had the lowest gross NPA of the five banks in 2026, at 1.2%.', ['b:gross_npa:2026']],
      ['Beta Bank had the third lowest gross NPA of the five banks in 2026.', ['b:gross_npa:2026']], ['Sigma Bank had the lowest gross NPA of the five banks in 2026, at 3.43%, and Alpha Bank the highest, at 1.15%.', G],
      ['Alpha Bank had the lowest gross NPA of the five banks in 2026, at 3.43%.', G], ['Alpha Bank had the highest NIM of the five banks in 2026.', N], ['Alpha Bank had the lowest gross NPA and the highest NIM of the five banks in 2026.', [...G, ...N]],
      // Among how many: missing, wrong, or everyone.
      ['Alpha Bank has the lowest gross NPA in 2026.', G], ['Alpha Bank had the lowest gross NPA of the seven banks in 2026.', G], ['Alpha Bank has the lowest gross NPA of all banks in India in 2026.', G], ['Alpha Bank has the lowest gross NPA in the industry in 2026.', G],
      // A tie has no single winner, one year has two figures only, and "bad loans" is two measures.
      ['Alpha Bank had the second lowest net NPA of the five banks in 2026.', ['a:net_npa:2026']], ['Beta Bank had the lowest gross NPA of the five banks in FY2025.', ['b:gross_npa:2025']], ['Alpha Bank had the lowest bad loans of the five banks in 2026.', G],
      // Not cited, judged, denied, a reason, advice, a forecast.
      ['Beta Bank had the second lowest gross NPA of the five banks in 2026.', G], ['Alpha Bank is the best of the five banks in 2026.', G], ['Alpha Bank does not have the lowest gross NPA of the five banks in 2026.', G], ['Alpha Bank had the lowest gross NPA of the five banks in 2026 because it lends with care.', G],
      ['Alpha Bank had the lowest gross NPA of the five banks in 2026, so it is the one to own.', G], ['Alpha Bank will have the lowest gross NPA of the five banks in 2026.', G], ['Alpha Bank had the lowest gross NPA of the five banks in 2026 and the safest loans.', G],
      ['Alpha Bank’s gross NPA is at its lowest in six years.', G],
    ];
    assert.deepEqual(rows.flatMap(([t, ids]) => (problems(t, ids).length ? [] : [t])), []);
  });
});

it('says a place in our own words when the model’s cannot be checked', () => {
  const said = (text: string, id: string) => settle({ headline: text, headlineCitationIds: [id], sections: [{ title: 'Key figures', blocks: [{ text: 'Alpha Bank had the lowest gross NPA of the five banks in 2026, at 1.15%.', citationIds: ['a:gross_npa:2026'] }] }], gaps: [], followUps: [] }, evidence, new Set(['headline']), () => '').headline;
  assert.equal(said('Gamma Bank tops all lenders with the highest NIM anywhere, at 5.91%.', 'c:nim:2026'), 'Gamma Bank had the highest net interest margin of the five banks in 2026, at 5.91%.');
  assert.equal(said('Beta Bank has nearly the lowest gross NPA around, at 1.2%.', 'b:gross_npa:2026'), 'Beta Bank had the second lowest gross NPA of the five banks in 2026, at 1.2%.');
  // Two share this figure, so only the figure is said.
  assert.match(said('Alpha Bank has the lowest net NPA anywhere, at 0.39%.', 'a:net_npa:2026'), /^Alpha Bank’s net bad loans were 0.39% in the year/);
});

describe('one place for two measures, ties and older years', () => {
  it('is only taken when each measure has its own place', () => {
    assert.ok(problems('Beta Bank had the second lowest gross NPA and net interest margin of the five banks in 2026.', ['b:gross_npa:2026', 'b:nim:2026']).length);
    assert.ok(problems('Alpha Bank’s gross NPA and net NPA were the lowest of the five banks in 2026.', ['a:gross_npa:2026', 'a:net_npa:2026']).length);
  });
  it('is also a place when it is called one', () => {
    for (const t of ['Beta Bank took third place on gross NPA in 2026.', 'Alpha Bank and Beta Bank shared second place on net NPA in 2026.', 'Beta Bank ranked first on gross NPA in 2026, at 1.2%.']) assert.ok(problems(t, ['a:net_npa:2026', 'b:net_npa:2026', 'b:gross_npa:2026']).length, t);
  });
  const old = { ...evidence, facts: new Map([...evidence.facts, ...([['a', 2.1], ['b', 1.9], ['c', 0.9], ['d', 3], ['e', 0.4]] as [Who, number][]).map(([w, v]) => fact(w, 'net_npa', v, 2022))]) };
  it('gives companies with the same figure the same place', () => {
    const [line] = rankingLines([...evidence.facts.values()].filter((f) => f.metricKeys![0] === 'net_npa'), () => true, (f) => f.company!.name[0]);
    assert.match(line, /1\. G 0\.25% .*2 \(shared\)\. A 0\.39% .*2 \(shared\)\. B 0\.39% .*4\. D 0\.5%/);
  });
  it('is worked out for the year that was asked, and says which', () => {
    const [line] = rankingLines([...old.facts.values()].filter((f) => f.metricKeys![0] === 'net_npa'), () => true, (f) => f.company!.name[0], 2022);
    assert.match(line, /year 2022.*1\. S 0\.4%/);
    const text = placeInWords(old.facts.get('e:net_npa:2022')!, [...old.facts.values()], 'Sigma Bank', 'net NPA')!;
    assert.equal(text, 'Sigma Bank had the lowest net NPA of the five banks in 2022, at 0.4%.');
    const check = (t: string) => checkText({ where: '', text: t, citationIds: ['e:net_npa:2022'], requireCitation: true }, old).length;
    assert.equal(check(text), 0); assert.ok(check('Sigma Bank had the lowest net NPA of the five banks, at 0.4%.'), 'a place without its year');
    assert.ok(problems('Alpha Bank had the lowest gross NPA of the five banks, at 1.15%.', G).length, 'also of the newest year');
  });
});
