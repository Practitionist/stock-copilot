import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InstrumentRef, MetricPoint } from '../../../contracts/index.ts';
import { EvidenceLedger } from '../evidence/ledger.ts';
import { checkText } from '../validation/answer.ts';
import { unlikeNotes } from './many.ts';
import { asksBasis, howMeasured, judgesNothing, noAccounts, notWhatFiguresShow } from './own-words.ts';

const bank = (id: string, coverage = true): InstrumentRef => ({ id: `NSE:${id}`, symbol: id, exchange: 'NSE', name: `${id} Bank Limited`, country: 'IN', sector: null, currency: 'INR', entityType: 'BANK', coverage } as unknown as InstrumentRef);
const point = (key: string, y: number, value: number, stated?: object) => ({ key, periodType: 'ANNUAL', periodEnd: `${y}-03-31`, value, currency: null, status: 'OK', reason: null, formulaVersion: 't@1', provenance: null, ...(stated ? { stated: { label: 'x', basis: 'b', measuredBy: null, also: null, ...stated } } : {}) } as unknown as MetricPoint);
const ALPHA = bank('Alpha'), PEERS = [bank('Beta'), bank('Gamma')], GROSS = [[2021, 1.32], [2022, 1.17], [2023, 1.12], [2024, 1.24], [2025, 1.33], [2026, 1.15]] as const;
const ledger = () => { const l = new EvidenceLedger(); for (const [y, v] of GROSS) l.addMetric(ALPHA, point('gross_npa', y, v)); l.addMetric(PEERS[0], point('gross_npa', 2026, 1.2)); l.addMetric(PEERS[1], point('gross_npa', 2026, 3.43)); return l; };

describe('a claim in the question that the figures do not bear out', () => {
  it('is said to be wrong, with the years it did happen', () => {
    const t = notWhatFiguresShow('Since Alpha Bank’s gross NPA has been rising steadily every year since its merger and is now the worst among private banks, can you explain why their asset quality collapsed?', ALPHA, ['gross_npa'], ledger())!;
    assert.equal(t.text, 'The figures do not show that. Alpha Bank’s gross NPA was 1.32% in 2021, 1.17% in 2022, 1.12% in 2023, 1.24% in 2024, 1.33% in 2025 and 1.15% in 2026. It rose in 2024 and 2025 and fell in 2022, 2023 and 2026. Alpha Bank had the lowest gross NPA of the three banks in 2026, at 1.15%.');
    assert.equal(t.citationIds.length, 6);
  });
  it('is left alone when it is true, or when nothing is claimed', () => {
    for (const q of ['Alpha Bank’s gross NPA rose every year since 2023 until when?', 'How did the gross NPA of Alpha Bank change every year?', 'Why does Alpha Bank have the lowest gross NPA? It is the lowest', 'Rank the banks on gross NPA', 'Alpha Bank’s gross NPA is the lowest, why?']) assert.equal(notWhatFiguresShow(q.replace('until when?', ''), ALPHA, ['gross_npa'], q.includes('2023') ? (() => { const l = new EvidenceLedger(); for (const [y, v] of [[2023, 1.12], [2024, 1.24], [2025, 1.33]] as const) l.addMetric(ALPHA, point('gross_npa', y, v)); return l; })() : ledger()), null, q);
  });
});
describe('what else our own code says', () => {
  it('compares nobody with a company that measures it another way', () => {
    const l = new EvidenceLedger(), a = l.addMetric(ALPHA, point('provision_coverage', 2026, 75.8))!, b = l.addMetric(PEERS[0], point('provision_coverage', 2026, 80.49, { unlike: 'it counts loans already written off, and most of the others do not' }))!, c = l.addMetric(PEERS[1], point('provision_coverage', 2026, 70))!;
    const check = (text: string, ids: string[]) => checkText({ where: '', text, citationIds: ids, requireCitation: true }, l).length;
    assert.ok(check('Beta Bank had a higher provision coverage than Alpha Bank in 2026: 80.49% against 75.8%.', [b.id, a.id])); assert.equal(check('Alpha Bank had a higher provision coverage than Gamma Bank in 2026: 75.8% against 70%.', [a.id, c.id]), 0);
    assert.deepEqual(unlikeNotes([b.id, a.id], l), ['Beta Bank, provision coverage: it counts loans already written off, and most of the others do not.']);
  });
  it('how each bank measures it, when that is asked', () => {
    const l = new EvidenceLedger(), without = 'not counting loans already written off in the books';
    l.addMetric(ALPHA, point('provision_coverage', 2026, 70, { measuredBy: without })); l.addMetric(PEERS[0], point('provision_coverage', 2026, 71, { measuredBy: without })); l.addMetric(PEERS[1], point('provision_coverage', 2026, 80, { measuredBy: 'counting loans already written off in the books', unlike: 'it counts loans already written off, which the others do not' })); 
    const q = 'Which bank has the best provision coverage and on what basis is it computed, with or without technical write-offs?';
    assert.ok(asksBasis(q)); assert.ok(!asksBasis('Rank them on provision coverage'));
    assert.equal(howMeasured(['provision_coverage'], l)!.text, 'Provision coverage, not counting loans already written off in the books: Alpha Bank and Beta Bank. Counting loans already written off in the books: Gamma Bank.');
  });
  it('that it does not judge who is better run', () => {
    for (const q of ['and say which is the better run book.', 'Which one is better managed?', 'Which is better, Axis or Kotak?', 'who runs the stronger book?']) assert.ok(judgesNothing(q), q);
    for (const q of ['Which bank has the best provision coverage?', 'Which bank has the better NIM?', 'Which improved the most?']) assert.equal(judgesNothing(q), null, q);
  });
  it('whose figures are lacking, first', () => {
    assert.equal(noAccounts([bank('State', false), ALPHA]), 'We do not have figures for State Bank. The answer is about Alpha Bank.');
    assert.equal(noAccounts([ALPHA]), null); assert.equal(noAccounts([bank('State', false)]), null);
  });
});
