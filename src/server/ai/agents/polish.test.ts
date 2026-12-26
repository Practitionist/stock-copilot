import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Answer } from '../../../contracts/copilot.ts';
import type { MetricPoint } from '../../../contracts/index.ts';
import { EvidenceLedger } from '../evidence/ledger.ts';
import { BANK, EXAMPLE, US } from '../testing/fixtures.ts';
import { hasBothSides, inPlainWords, polished, sidesByCompany, whyMissing, withAllPlaces, withNewestStep, withReasons, yearByYear } from './polish.ts';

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
describe('a figure beside an older one', () => {
  const two = () => { const ledger = new EvidenceLedger(), add = (value: number, periodEnd: string) => ledger.addMetric(EXAMPLE, point('profit_growth_yoy', value, { periodEnd }))!.id; return { ledger, add, now: add(7.39, '2026-03-31'), old: add(20.88, '2023-03-31') }; };
  const said = (ids: string[]) => answer('Here is what we found.', [], [{ title: 'Growth and profit', blocks: [{ text: 'Example’s profit growth was 7.39% in the year to 31 March 2026, against 20.88% in the year to 31 March 2023.', citationIds: ids }] }]);
  it('is set against the year before when we have it', () => {
    const { ledger, add, now, old } = two(), before = add(9.1, '2025-03-31'), a = yearByYear(said([now, old]), ledger, 'Is it healthy? Explain in simple words.');
    assert.deepEqual(a.sections[0]!.blocks, [{ text: 'Example Industries’ profit growth was 7.39% in the year to 31 March 2026, against 9.1% in the year to 31 March 2025.', citationIds: [now, before] }]);
  });
  it('says how far back it goes when that was asked, or nothing nearer is there', () => {
    const { ledger, add, now, old } = two(), far = 'Example’s profit growth was 7.39% in the year to 31 March 2026, against 20.88% three years earlier, in the year to 31 March 2023.';
    assert.equal(texts(yearByYear(said([now, old]), ledger, 'Is it healthy?'))[0], far);
    add(9.1, '2025-03-31');
    for (const q of ['How has growth changed over the last five years?', 'What changed since 2023?']) assert.equal(texts(yearByYear(said([now, old]), ledger, q))[0], far, q);
  });
});
it('says each bank of a comparison once, and one that is measured otherwise with its reason', () => {
  const ledger = new EvidenceLedger(), names: [string, number][] = [['Alpha', 75.8], ['Beta', 73.57], ['Delta', 67.21], ['Omega', 80.49]];
  const ids = names.map(([n, v]) => ledger.addMetric({ ...BANK, id: `NSE:${n.toUpperCase()}`, symbol: n.toUpperCase(), name: `${n} Bank Limited` }, point('provision_coverage', v))!.id);
  ledger.facts.get(ids[3]!)!.unlike = 'it counts loans already written off, and most of the others do not';
  const a = withAllPlaces(answer('Alpha Bank had the highest provision coverage of the three banks in 2026, at 75.8%.', [ids[0]!], [{ title: 'What the numbers show', blocks: [{ text: 'Omega Bank’s provision coverage was 80.49% in the year to 31 March 2026. Beta Bank’s provision coverage was 73.57% in the year to 31 March 2026.', citationIds: [ids[3]!, ids[1]!] }] }], ['Provision coverage: Omega Bank, at 80.49% in 2026, stands beside the order and not in it, because it counts loans already written off, and most of the others do not.', 'Something else.']), ['provision_coverage'], ledger);
  assert.deepEqual(texts(a), ['Provision coverage in the year to 31 March 2026, highest first: Alpha Bank 75.8%, Beta Bank 73.57%, Delta Bank 67.21%. Omega Bank, at 80.49%, is not in this order, because it counts loans already written off, and most of the others do not.']);
  assert.deepEqual(a.gaps, ['Something else.']);
});

describe('what changed starts from the newest year', () => {
  const Q = 'Example revenue, net profit and ROE';
  const open = () => { const ledger = new EvidenceLedger(), id = (key: string, value: number, y: number) => ledger.addMetric(EXAMPLE, point(key, value, { periodEnd: `${y}-03-31` }))!.id; return { ledger, roe: [14.29, 14.56, 16.09].map((v, i) => id('roe', v, 2026 - i)), margin: [24.53, 24.66, 26.1].map((v, i) => id('net_margin', v, 2026 - i)) }; };
  const head = 'Example’s ROE was 14.29% and its net margin was 24.53% in the year to 31 March 2026.';
  const newest = (what: string, a: string, z: string) => `Example Industries’ ${what} was ${a} in the year to 31 March 2026, against ${z} in the year to 31 March 2025.`;
  it('puts the newest step in place of an older one', () => {
    const { ledger, roe, margin } = open();
    const a = withNewestStep(answer(head, [roe[0]!, margin[0]!], [{ title: 'What the numbers show', blocks: [{ text: 'ROE was 14.56% in the year to 31 March 2025, against 16.09% in the year to 31 March 2024. Net margin was 24.66% in the year to 31 March 2025, against 26.1% in the year to 31 March 2024.', citationIds: [roe[1]!, roe[2]!, margin[1]!, margin[2]!] }] }]), ledger, Q);
    assert.deepEqual(texts(a), [newest('ROE', '14.29%', '14.56%'), newest('net margin', '24.53%', '24.66%')]);
  });
  it('adds it when the answer leaves it out, once, and keeps it when the headline is tidied', () => {
    const { ledger, roe, margin } = open(), good = { text: 'ROE was 14.29% in the year to 31 March 2026, against 14.56% a year earlier.', citationIds: [roe[0]!, roe[1]!] };
    const a = withNewestStep(answer(head, [roe[0]!, margin[0]!], [{ title: 'What the numbers show', blocks: [good] }]), ledger, Q);
    assert.deepEqual(a.sections, [{ title: 'What changed', blocks: [{ text: newest('net margin', '24.53%', '24.66%'), citationIds: [margin[0], margin[1]] }] }, { title: 'What the numbers show', blocks: [good] }]);
    assert.deepEqual(polished(a, { ...over(ledger), question: Q }).sections, a.sections);
    assert.deepEqual(withNewestStep(a, ledger, Q), a);
  });
  it('leaves questions about more years or another year alone, and invents nothing', () => {
    const { ledger, roe, margin } = open(), a = answer(head, [roe[0]!, margin[0]!], []);
    for (const q of ['ROE over the last five years', 'ROE in FY2025', 'ROE since 2021']) assert.equal(withNewestStep(a, ledger, q), a);
    const lone = new EvidenceLedger(), id = lone.addMetric(EXAMPLE, point('roe', 14.29))!.id;
    assert.deepEqual(withNewestStep(answer('Example’s ROE was 14.29%.', [id], []), lone, Q).sections, []);
  });
  it('takes one figure that fits both years for the year it is given for', () => {
    const ledger = new EvidenceLedger(), ids = [2026, 2025].map((y) => ledger.addMetric(EXAMPLE, point('roe', 14.29, { periodEnd: `${y}-03-31` }))!.id), step = newest('ROE', '14.29%', '14.29%');
    for (const headline of ['ROE was 14.29% in the year to 31 March 2026.', 'ROE was 14.29%.']) assert.deepEqual(texts(withNewestStep(answer(headline, ids, []), ledger, 'Example ROE')), [step], headline);
    for (const headline of ['ROE was 14.29% in FY2026, against 14.29% in FY2025.', 'ROE was 14.29% in both FY2025 and FY2026.', 'ROE was 14.29% in FY2026, the same as a year earlier.', 'ROE was 14.29%, against 14.29% a year earlier.']) assert.deepEqual(texts(withNewestStep(answer(headline, ids, []), ledger, 'Example ROE')), [], headline);
  });
  it('keeps what a sentence beside the older step says without a figure, with its sources', () => {
    const { ledger, roe, margin } = open(), sales = [900, 800].map((v, i) => ledger.addMetric(EXAMPLE, point('revenue', v, { periodEnd: `${2026 - i}-03-31`, currency: 'INR' }))!.id), old = 'ROE was 14.56% in FY2025, against 16.09% in FY2024.';
    const block = (text: string, ids: string[]) => withNewestStep(answer('ROE was 14.29% in the year to 31 March 2026.', [roe[0]!], [{ title: 'Numbers', blocks: [{ text: `${old} ${text}`, citationIds: [roe[1]!, roe[2]!, ...ids] }] }]), ledger, 'Example ROE and revenue').sections[0]!.blocks;
    const step = { text: newest('ROE', '14.29%', '14.56%'), citationIds: [roe[0], roe[1]] };
    assert.deepEqual(block('Revenue rose.', sales), [step, { text: 'Revenue rose.', citationIds: sales }]);
    assert.deepEqual(block('Net margin was 24.53% in FY2026 and revenue rose.', [margin[0]!, ...sales]), [step, { text: 'Net margin was 24.53% in FY2026 and revenue rose.', citationIds: [margin[0], ...sales] }]);
    assert.deepEqual(block('Both fell for two years running.', []).at(-1), { text: 'Both fell for two years running.', citationIds: [roe[1], roe[2]] });
  });
  it('sets the newest step beside a sentence that also says something else', () => {
    const { ledger, roe } = open(), none = ledger.addMetric(EXAMPLE, point('fcf', null))!.id;
    for (const more of ['but free cash flow is not available', 'and revenue rose']) {
      const block = { text: `ROE was 14.56% in FY2025, against 16.09% in FY2024, ${more}.`, citationIds: [roe[1]!, roe[2]!, none] };
      const a = withNewestStep(answer('ROE was 14.29% in the year to 31 March 2026.', [roe[0]!], [{ title: 'Numbers', blocks: [block] }]), ledger, 'Example ROE and free cash flow');
      assert.deepEqual(a.sections, [{ title: 'Numbers', blocks: [{ text: newest('ROE', '14.29%', '14.56%'), citationIds: [roe[0], roe[1]] }, block] }]);
    }
  });
});
