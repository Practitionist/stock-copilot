import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Answer } from '../../../contracts/copilot.ts';
import type { MetricPoint } from '../../../contracts/index.ts';
import { EvidenceLedger } from '../evidence/ledger.ts';
import { BANK, EXAMPLE, US } from '../testing/fixtures.ts';
import { hasBothSides, inPlainWords, polished, sidesByCompany, whyMissing, withAllPlaces, withReasons } from './polish.ts';

const NEEDS_DEBT = 'Not enough data. Missing: total debt.';
const point = (key: string, value: number | null, over: Partial<MetricPoint> = {}): MetricPoint => ({ key, periodType: 'ANNUAL', periodEnd: '2026-03-31', value, currency: null, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', reason: value === null ? NEEDS_DEBT : null, formulaVersion: 't@1', provenance: null, ...over });
function set() {
  const ledger = new EvidenceLedger(), add = (c: typeof EXAMPLE, p: MetricPoint) => ledger.addMetric(c, p)!.id;
  return { ledger, roce: add(EXAMPLE, point('roce', 21.4)), before: add(EXAMPLE, point('roce', 23.1, { periodEnd: '2025-03-31' })), margin: add(EXAMPLE, point('operating_margin', 14.2)), none: add(EXAMPLE, point('debt_to_equity', null)), accruals: add(EXAMPLE, point('accruals_ratio', 4.1)), other: add(US, point('roce', 18.2)) };
}
const answer = (headline: string, ids: string[], sections: Answer['sections'], gaps: string[] = []): Answer => ({ headline, headlineCitationIds: ids, sections, gaps, followUps: [] });
const texts = (a: Answer) => a.sections.flatMap((s) => s.blocks.map((b) => b.text));
const over = (ledger: EvidenceLedger) => ({ ledger, question: 'How is Example doing?', quick: true, keepsHeadline: true });

describe('an answer that says nothing twice', () => {
  it('drops a sentence whose every figure the headline gives, and keeps what adds something', () => {
    const { ledger, roce, before, margin } = set(), head = 'Example’s ROCE was 21.4% in the year to 31 March 2026.';
    const a = polished(answer(head, [roce], [{ title: 'What the numbers show', blocks: [
      { text: 'Example had a ROCE of 21.4%.', citationIds: [roce] },
      { text: 'Example’s ROCE was 21.4% in the year to 31 March 2026. The operating margin was 14.2%.', citationIds: [roce, margin] },
      { text: 'ROCE was 21.4%, against 23.1% a year earlier.', citationIds: [roce, before] },
      { text: 'ROCE fell in the year, to 21.4%.', citationIds: [roce] },
    ] }]), over(ledger));
    assert.deepEqual(texts(a), ['The operating margin was 14.2%.', 'ROCE was 21.4%, against 23.1% a year earlier.', 'ROCE fell in the year, to 21.4%.']);
    assert.equal(texts(polished(answer(head, [roce], [{ title: 'x', blocks: [{ text: 'Example had a ROCE of 21.4%.', citationIds: [roce] }] }]), { ...over(ledger), keepsHeadline: false })).length, 1, 'the headline will be replaced');
  });
  it('counts what we lack as a gap, not as something to worry about, and says why once', () => {
    const { ledger, roce, none } = set();
    const a = polished(answer('Here is the evidence.', [roce], [{ title: 'Evidence that supports the company', blocks: [{ text: 'Example’s ROCE was 21.4%.', citationIds: [roce] }] }, { title: 'Evidence to worry about', blocks: [{ text: 'Example Industries’ debt to equity is not available.', citationIds: [none] }] }]), over(ledger));
    assert.deepEqual(a.sections.map((s) => s.title), ['Evidence that supports the company']);
    assert.equal(a.gaps.length, 1);
    assert.ok(!hasBothSides(a));
    assert.deepEqual(withReasons(['Not in the sources we have: debt to equity for Example Industries.'], ledger), ['Not in the sources we have: debt to equity for Example Industries. It needs total debt, which the data we read does not have.']);
  });
  it('leaves the accruals ratio to questions about the accounts', () => {
    const { ledger, roce, accruals } = set(), a = answer('Here is how it is doing.', [roce], [{ title: 'What the numbers show', blocks: [{ text: 'Example’s ROCE was 21.4%.', citationIds: [roce] }, { text: 'Example’s accruals ratio was 4.1%.', citationIds: [accruals] }] }]);
    assert.equal(texts(polished(a, over(ledger))).length, 1);
    assert.equal(texts(polished(a, { ...over(ledger), question: 'Any red flags in the accounts?' })).length, 2);
    assert.equal(texts(polished(a, { ...over(ledger), quick: false })).length, 2);
  });
});
it('says whose evidence it is when there are two companies', () => {
  const { ledger, roce, other, margin } = set();
  const a = sidesByCompany(answer('Here is the evidence.', [], [{ title: 'Evidence that supports the company', blocks: [{ text: 'Example’s ROCE was 21.4%.', citationIds: [roce] }, { text: 'Sample Software’s ROCE was 18.2%.', citationIds: [other] }] }, { title: 'Evidence to worry about', blocks: [{ text: 'Example’s operating margin was 14.2%.', citationIds: [margin] }] }]), ledger);
  // One in favour and the other to worry about would be a tip.
  assert.deepEqual(a.sections.map((s) => s.title), ['What the numbers show: Example Industries', 'What the numbers show: Sample Software']);
  assert.ok(!hasBothSides(a));
  const fair = sidesByCompany(answer('Here is the evidence.', [], [{ title: 'Evidence that supports the company', blocks: [{ text: 'Example’s ROCE was 21.4%.', citationIds: [roce] }, { text: 'Sample Software’s ROCE was 18.2%.', citationIds: [other] }] }, { title: 'Evidence to worry about', blocks: [{ text: 'Example’s operating margin was 14.2%.', citationIds: [margin] }, { text: 'Sample Software’s ROCE was 18.2%.', citationIds: [other] }] }]), ledger);
  assert.deepEqual(fair.sections.map((s) => s.title), ['Evidence that supports Example Industries', 'Evidence that supports Sample Software', 'Evidence to worry about at Example Industries', 'Evidence to worry about at Sample Software']);
  assert.ok(hasBothSides(fair));
});
it('names the year of a comparison and lists every place', () => {
  const ledger = new EvidenceLedger(), banks = [['Alpha', 0.38], ['Beta', 0.52], ['Delta', 0.25], ['Omega', 0.7]].map(([n, v]) => ledger.addMetric({ ...BANK, id: `NSE:${String(n).toUpperCase()}`, symbol: String(n).toUpperCase(), name: `${n} Bank Limited` }, point('net_npa', v as number))!.id);
  const a = withAllPlaces(answer('Delta Bank had the lowest net NPA of the four banks, at 0.25%.', [banks[2]!], [{ title: 'What the numbers show', blocks: [{ text: 'Delta Bank had the lowest net NPA of the four banks, at 0.25%. Omega Bank had the highest net NPA of the four banks, at 0.7%.', citationIds: [banks[2]!, banks[3]!] }] }]), ['net_npa'], ledger);
  assert.equal(a.headline, 'In the year to 31 March 2026, Delta Bank had the lowest net NPA of the four banks, at 0.25%.');
  assert.deepEqual(texts(a), ['Net NPA in the year to 31 March 2026, lowest first: Delta Bank 0.25%, Alpha Bank 0.38%, Beta Bank 0.52%, Omega Bank 0.7%.']);
});
it('uses plain words', () => {
  assert.equal(inPlainWords(answer('Revenue growth (YoY) was 3.85%.', ['f1'], [])).headline, 'Revenue growth was 3.85%.');
  assert.equal(whyMissing('Not enough data. Missing: inventory, inventory a year earlier.'), 'It needs inventory and inventory a year earlier, which the data we read does not have.');
  assert.equal(whyMissing('Not a meaningful measure for banks.'), 'Not a meaningful measure for banks.');
  assert.equal(whyMissing(null), null);
});
