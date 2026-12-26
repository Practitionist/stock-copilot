import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METRICS } from '../../../contracts/metrics.ts';
import { periodLabel } from '../evidence/format.ts';
import { checkText, type EvidenceIndex } from './answer.ts';
import { changeInWords, changeLines, changesOf, furthest, pairOf } from './changes.ts';
import { pointsBetween } from '../../finance/change.ts';
import type { Fact } from './factsheet.ts';
import { settle } from './settle.ts';

/** Made-up banks. Alpha rose, Delta did not move, Beta and Sigma tie on net interest margin, and Omega has no 2022. */
const NAMES = { a: 'Alpha Bank Limited', b: 'Beta Bank Limited', c: 'Gamma Bank Limited', d: 'Delta Bank Limited', e: 'Sigma Bank Limited', o: 'Omega Bank Limited' } as const;
type Who = keyof typeof NAMES;
const VALUES: Record<string, Record<number, Partial<Record<Who, number>>>> = {
  net_npa: { 2022: { a: 0.32, b: 0.67, c: 1.53, d: 0.5, e: 1.34 }, 2025: { a: 0.43, b: 0.4, c: 0.53, d: 0.5, e: 0.3 }, 2026: { a: 0.38, b: 0.39, c: 0.48, d: 0.5, e: 0.39, o: 0.9 } },
  nim: { 2022: { a: 4, b: 3.5, c: 6, d: 4.2, e: 3.9 }, 2026: { a: 3.5, b: 3.8, c: 5.91, d: 4.1, e: 4.2 } },
};
const ALL = Object.entries(VALUES).flatMap(([key, years]) => Object.entries(years).flatMap(([year, by]) => (Object.entries(by) as [Who, number][]).map(([who, value]): Fact => {
  const periodEnd = `${year}-03-31`;
  return { id: `${who}:${key}:${year}`, label: `${NAMES[who]}: ${METRICS.find((m) => m.key === key)!.label}, ${periodLabel('ANNUAL', periodEnd)}`, value, unit: 'percent', source: 't', asOf: periodEnd, metricKeys: [key], company: { id: `NSE:${who.toUpperCase()}`, name: NAMES[who], country: 'IN' }, periodEnd, periodType: 'ANNUAL' };
})));
const evidence: EvidenceIndex = { passages: new Map(), facts: new Map(ALL.map((f) => [f.id, f])), changes: new Set(ALL.flatMap((a) => ALL.map((b) => pairOf(a, b)))) };
const N = (w: Who, ...years: number[]) => (years.length ? years : [2022, 2026]).map((y) => `${w}:net_npa:${y}`), M = (w: Who) => [`${w}:nim:2022`, `${w}:nim:2026`];
const problems = (text: string, ids: string[]) => { for (const id of ids) assert.ok(evidence.facts.has(id), id); return checkText({ where: '', text, citationIds: ids, requireCitation: true }, evidence).map((i) => i.detail); };
const name = (id: string) => NAMES[id.slice(4).toLowerCase() as Who].replace(' Limited', '');

describe('who moved the most', () => {
  it('is accepted when the figures of all of them say so', () => {
    const rows: [string, string[]][] = [
      ['Gamma Bank’s net NPA fell the most of the five banks since 2022, by 1.05 percentage points, from 1.53% to 0.48%.', N('c')], ['Gamma Bank improved its net NPA the most of the five banks since 2022.', N('c')],
      ['Gamma Bank improved its net NPA the most of the five banks since 2022, from 1.53% to 0.48%.', N('c')], ['Of the five banks, Gamma Bank had the biggest fall in net NPA since 2022, of 1.05 percentage points.', N('c')],
      ['Sigma Bank’s net NPA fell the second most of the five banks since FY2022, by 0.95 percentage points.', N('e')], ['Alpha Bank’s net NPA rose the most of the five banks since 2022, by 0.06 percentage points.', N('a')],
      ['Alpha Bank’s net NPA worsened the most of the five banks over the last four years.', N('a')], ['Sigma Bank’s net NPA fell the most of the five banks between 2022 and 2025.', N('e', 2022, 2025)],
      ['Alpha Bank’s net interest margin fell the most of the five banks since 2022, by 0.5 percentage points.', M('a')], ['Alpha Bank’s net NPA rose by 0.06 percentage points since 2022.', N('a')],
      ['Alpha Bank’s net NPA fell by 0.05 percentage points in the year to 31 March 2026.', N('a', 2025, 2026)],
    ];
    assert.deepEqual(rows.flatMap(([t, ids]) => { const p = problems(t, ids); return p.length ? [`${t} -> ${p.join('; ')}`] : []; }), []);
  });
  it('is refused when it is false, a per cent of a per cent, or unclear', () => {
    const rows: [string, string[]][] = [
      ['Sigma Bank’s net NPA fell the most of the five banks since 2022.', N('e')], ['Gamma Bank’s net NPA fell the second most of the five banks since 2022.', N('c')], ['Gamma Bank’s net NPA rose the most of the five banks since 2022.', N('c')],
      ['Alpha Bank improved its net NPA the most of the five banks since 2022.', N('a')], ['Delta Bank’s net NPA fell the least of the five banks since 2022.', N('d')],
      // Another start gives another order.
      ['Gamma Bank’s net NPA fell the most of the five banks between 2022 and 2025.', N('c', 2022, 2025)], ['Gamma Bank’s net NPA fell the most of the five banks since 2025.', N('c', 2025, 2026)],
      ['Gamma Bank’s net NPA fell the most of the six banks since 2022.', N('c')], ['Gamma Bank improved its net NPA the most since 2022.', N('c')], ['Gamma Bank’s net NPA fell the most of the five banks.', N('c')],
      ['Gamma Bank’s net NPA fell by 69% since 2022.', N('c')], ['Gamma Bank’s net NPA fell by 1.05% since 2022.', N('c')], ['Gamma Bank’s net NPA fell by 1.5 percentage points since 2022.', N('c')], ['Gamma Bank’s net NPA rose by 1.05 percentage points since 2022.', N('c')],
      ['Gamma Bank’s net NPA fell the most of the five banks since 2022, from 0.48% to 1.53%.', N('c')],
      // The size belongs to another bank.
      ['Sigma Bank’s net NPA fell by 1.05 percentage points since 2022.', [...N('c'), ...N('e')]], ['Gamma Bank’s net NPA fell more than any other bank since 2022.', N('c')],
      ['Beta Bank’s net interest margin rose the most of the five banks since 2022.', M('b')], ['Omega Bank’s net NPA fell the most of the five banks since 2022.', ['o:net_npa:2026']],
      ['Gamma Bank improved its net NPA the most of the five banks since 2022, thanks to strict lending.', N('c')], ['Gamma Bank improved its net NPA the most of the five banks since 2022.', ['c:net_npa:2026']],
    ];
    assert.deepEqual(rows.filter(([t, ids]) => !problems(t, ids).length).map(([t]) => t), []);
  });
});

describe('the size of a change', () => {
  it('is never taken from a model that subtracted by itself', () => {
    const text = 'Gamma Bank’s net NPA fell by 1.05 percentage points since 2022.', where = { where: '', text, citationIds: N('c'), requireCitation: true };
    assert.equal(checkText(where, evidence).length, 0); assert.ok(checkText(where, { ...evidence, changes: undefined }).some((i) => i.kind === 'unsupported_number'));
  });
});

describe('the change in our own words', () => {
  const net = changesOf(ALL, 'net_npa', 2022, 2026), nim = changesOf(ALL, 'nim', 2022, 2026);
  it('leaves out a bank without one of the years, and every sentence passes the check', () => {
    assert.deepEqual(net.map((c) => [c.company.name[0], c.points]), [['G', -1.05], ['S', -0.95], ['B', -0.28], ['D', 0], ['A', 0.06]]);
    for (const list of [net, nim]) for (const c of list) { const s = changeInWords(c, list, name, true); assert.deepEqual(problems(s.text, s.citationIds), [], s.text); }
    const s = changeInWords(changesOf(ALL, 'net_npa', 2022, 2025)[0], changesOf(ALL, 'net_npa', 2022, 2025), name, false); assert.deepEqual(problems(s.text, s.citationIds), [], s.text);
  });
  it('names the one that was asked about, a tie, and nobody', () => {
    assert.equal(furthest(net, true, name, true)!.text, 'Gamma Bank’s net NPA fell the most of the five banks since 2022, by 1.05 percentage points, from 1.53% to 0.48% in 2026.');
    assert.equal(furthest(nim, false, name, true)!.text, 'Beta Bank and Sigma Bank shared the biggest rise in net interest margin of the five banks since 2022, 0.3 percentage points each, to 2026.');
    assert.match(furthest(net.filter((c) => c.points < 0), false, name, true)!.text, /^None of the three banks had a rise in net NPA since 2022\.$/);
    assert.ok(changeLines(net, name, true, ['Omega Bank']).at(-1)!.includes('Omega Bank'));
  });
  it('replaces a claim that cannot be checked', () => {
    const text = 'Sigma Bank improved its net NPA the most since 2022, from 1.34% to 0.39%.', ids = N('e');
    const fixed = settle({ headline: text, headlineCitationIds: ids, sections: [{ title: 'What changed', blocks: [{ text, citationIds: ids }] }], gaps: [], followUps: [] }, evidence, new Set(['headline']), (s, b) => `${s}${b}`);
    assert.equal(fixed.headline, 'Sigma Bank’s net NPA fell the second most of the five banks since 2022, by 0.95 percentage points, from 1.34% to 0.39% in 2026.');
  });
});

describe('the size of a change between two named years', () => {
  it('belongs to both of them', () => {
    const only = { ...evidence, changes: new Set(['c:net_npa:2022 c:net_npa:2026']) }, say = (text: string, ids: string[]) => checkText({ where: '', text, citationIds: ids, requireCitation: true }, only).length;
    assert.ok(say('Gamma Bank’s net NPA fell by 1.05 percentage points between 2022 and 2025.', N('c', 2022, 2025, 2026)));
    assert.equal(say('Gamma Bank’s net NPA fell by 1.05 percentage points between 2022 and 2026.', N('c')), 0);
  });
  it('comes from the two figures as they are shown', () => { assert.equal(pointsBetween(1.005, 2).points, 0.99); assert.equal(pointsBetween(17.07, 16.42).points, -0.65); });
});
