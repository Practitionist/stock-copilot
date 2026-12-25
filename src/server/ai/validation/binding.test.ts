import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METRICS } from '../../../contracts/metrics.ts';
import { EvidenceLedger } from '../evidence/ledger.ts';
import { BANK, EXAMPLE, fakeDeps, PASSAGES, US } from '../testing/fixtures.ts';
import { displayValue, periodLabel } from '../evidence/format.ts';
import { checkText, type EvidenceIndex } from './answer.ts';
import type { Fact } from './factsheet.ts';
import { findTerms } from './terms.ts';

const A = { id: 'NSE:EXAMPLE', name: 'Example Industries Ltd', country: 'IN' as const };
const B = { id: 'NSE:SAMPLE', name: 'Sample Cables', country: 'IN' as const };
const fact = (id: string, key: string, value: number, year: number, over: Partial<Fact> = {}): [string, Fact] => {
  const m = METRICS.find((x) => x.key === key);
  const periodType = over.periodType ?? 'ANNUAL';
  const periodEnd = over.periodEnd ?? `${year}-03-31`;
  const unit = m?.unit === 'days' ? 'count' : m?.unit ?? 'percent';
  return [id, { id, label: `${(over.company ?? A).name}: ${m?.label ?? key}, ${periodLabel(periodType, periodEnd)}`, value, unit: unit as Fact['unit'], ...(unit === 'currency' ? { currency: 'INR' as const } : {}), source: 'test', asOf: `${year}-05-10`, metricKeys: [key], company: A, periodEnd, periodType, ...over }];
};
const evidence: EvidenceIndex = {
  facts: new Map([
    fact('roce26', 'roce', 21.4, 2026), fact('roce25', 'roce', 23.1, 2025), fact('opm26', 'operating_margin', 18, 2026), fact('opm25', 'operating_margin', 16, 2025), fact('npm26', 'net_margin', 9.81, 2026),
    fact('rev26', 'revenue', 5.2e10, 2026), fact('rev25', 'revenue', 4.6e10, 2025), fact('pat26', 'net_income', 5.1e9, 2026), fact('revg', 'revenue_growth_yoy', 13, 2026), fact('patg', 'profit_growth_yoy', 6.25, 2026), fact('patg25', 'profit_growth_yoy', -8, 2025), fact('cagr', 'revenue_cagr_3y', 12, 2026),
    fact('fcf', 'fcf', 1.1e9, 2026), fact('ocf', 'ocf', 3.1e9, 2026), fact('cash', 'ocf_to_net_income', 0.61, 2026), fact('de26', 'debt_to_equity', 0.62, 2026), fact('de25', 'debt_to_equity', 0.48, 2025), fact('days26', 'receivable_days', 84, 2026), fact('days25', 'receivable_days', 68, 2025),
    fact('gnpa26', 'gross_npa', 2.1, 2026), fact('gnpa25', 'gross_npa', 2.6, 2025), fact('nnpa', 'net_npa', 0.58, 2026), fact('pledge', 'promoter_pledge', 12.5, 2026), fact('q2', 'net_margin', 11.2, 2026, { periodType: 'QUARTER', periodEnd: '2026-09-30' }),
    fact('bRoce', 'roce', 18.2, 2026, { company: B }), fact('bRev', 'revenue', 2.4e10, 2026, { company: B }),
    fact('pts', 'operating_margin', 2, 2026, { derived: true, unit: 'points', label: 'Change in percentage points', periodEnd: null, periodType: undefined }),
  ]),
  passages: new Map([
    ['p1', { id: 'p1', text: 'Net interest\nmargin fell to 3.42% in FY26. The order book stood at ₹1,250 crore. We expect capex of ₹300 crore in FY27. Attrition was 14%, a little lower.\nEBITDA margin | 17.5% | 16.2%\nTax rate | 25.2% | 24.8%' }],
  ]),
};
const all = [...evidence.facts.keys(), 'p1'];
const check = (text: string) => checkText({ where: '', text, citationIds: all, requireCitation: true }, evidence);
const right = (rows: string[]) => { const failed = rows.flatMap((t) => { const i = check(t); return i.length ? [`${t} -> ${i.map((x) => x.detail).join('; ')}`] : []; }); assert.deepEqual(failed, []); };
const wrong = (rows: [string, RegExp][]) => { const missed = rows.flatMap(([t, why]) => { const i = check(t); return i.some((x) => x.kind === 'misattributed_number' && why.test(x.detail)) ? [] : [`${t} -> ${JSON.stringify(i.map((x) => x.detail))}`]; }); assert.deepEqual(missed, []); };

describe('the right measure', () => {
  it('accepts correct sentences, however they are worded', () => right([
    'ROCE was 21.4%, against 23.1% a year earlier.', 'Return on capital employed stood at 21.4%.', 'The company earned a 21.4% ROCE.', 'OPM was 18%.', 'The EBIT margin was 18% and the net margin was 9.81%.', 'Sales were ₹5,200 crore and PAT was ₹510 crore.',
    'Turnover of ₹5,200 crore produced net profit of ₹510 crore.', 'Revenue and net profit were ₹5,200 crore and ₹510 crore.', 'Net profit, what is left after all costs and tax, was ₹510 crore.', 'Net profit was 9.81% of revenue.', 'Cash earned was 0.61 for each unit of reported profit.',
    'Free cash flow was ₹110 crore while operating cash flow was ₹310 crore.', 'D/E was 0.62.', 'GNPA was 2.1% and NNPA was 0.58%.', 'Customers took 84 days to pay, so receivables need watching.', 'Promoters pledged 12.5% of their shares.', 'Revenue grew 13%.', 'Revenue grew 12% a year over three years.', 'At 21.4%, ROCE was lower than before.',
  ]));
  it('rejects a right number under the wrong name', () => wrong([
    ['ROCE was 16%.', /sentence is about "ROCE"/], ['OPM was 21.4%.', /about "OPM"/], ['PAT was ₹5,200 crore.', /about "PAT"/], ['Revenue was ₹510 crore.', /about "Revenue"/], ['Sales were ₹5,200 crore and earnings were ₹310 crore.', /about "earnings"/],
    ['Revenue and net profit were ₹510 crore and ₹5,200 crore.', /about "Revenue"/], ['FCF was ₹310 crore.', /about "FCF"/], ['Revenue grew 6.25%.', /about "Revenue"/], ['GNPA was 0.58%.', /about "GNPA"/], ['NNPA was 2.1%.', /about "NNPA"/], ['The net margin was 18%.', /about "net margin"/],
    ['Capex was ₹5,200 crore.', /about "Capex"/], ['EBITDA margin was 18%.', /EBITDA margin/], ['Profit was 9.81%.', /about "Profit"/], ['Revenue grew 12%.', /about "Revenue"/], ['ROCE fell, and the margin was 21.4%.', /about "margin"/],
  ]));
  it('never rejects a label we show ourselves', () => {
    for (const m of METRICS) {
      const unit = (m.unit === 'days' ? 'count' : m.unit) as Fact['unit'];
      const f: Fact = { id: 'f1', label: `Example Industries: ${m.label}, year to 31 March 2026`, value: 47.3, unit, currency: 'INR', source: 't', asOf: '2026-05-10', metricKeys: [m.key], company: A, periodEnd: '2026-03-31', periodType: 'ANNUAL' };
      const text = `${f.label}: ${displayValue(47.3, unit, 'INR')}`;
      assert.deepEqual(checkText({ where: '', text, citationIds: ['f1'], requireCitation: true }, { facts: new Map([['f1', f]]), passages: new Map() }), [], text);
    }
  });
});

describe('the right period', () => {
  it('accepts correct periods', () => right([
    'In FY26, ROCE was 21.4%, against 23.1% in FY25.', 'ROCE was 21.4% in FY26 and 23.1% in FY25.', 'ROCE was 21.4% and 23.1% in FY26 and FY25.', 'ROCE went from 23.1% in FY25 to 21.4% in FY26.', 'For the year to March 2026, ROCE was 21.4%.', 'In 2025-26 ROCE was 21.4%.',
    'In the latest year ROCE was 21.4%.', 'The net margin was 11.2% in Q2 FY27.', 'ROCE has fallen since FY25 and is now 21.4%.',
  ]));
  it('rejects a right number in the wrong period', () => wrong([
    ['ROCE was 21.4% in FY25.', /year to March 2026.*"FY25"/], ['ROCE was 23.1% in FY26 and 21.4% in FY25.', /"FY26"/], ['ROCE was 23.1% and 21.4% in FY26 and FY25.', /"FY26"/], ['In the latest year ROCE was 23.1%.', /latest year/], ['The net margin was 11.2% in FY27.', /quarter to September 2026/],
    ['The net margin was 11.2% in Q3 FY27.', /Q3 FY27/], ['Last quarter ROCE was 21.4%.', /Last quarter/], ['ROCE was 23.1%, against 21.4% a year earlier.', /came after/], ['For the year to March 2025, ROCE was 21.4%.', /March 2025/],
  ]));
});

describe('the right company', () => {
  it('accepts correct companies', () => right(['ROCE was 21.4% at Example Industries and 18.2% at Sample Cables.', 'Sample Cables had revenue of ₹2,400 crore, while Example Industries had ₹5,200 crore.', 'ROCE at Example and Sample was 21.4% and 18.2%.', 'Example’s ROCE of 21.4% was above Sample’s 18.2%.']));
  it('rejects swapped companies', () => wrong([['Sample Cables had ROCE of 21.4%.', /belongs to Example Industries/], ['ROCE was 18.2% at Example Industries and 21.4% at Sample Cables.', /belongs to Sample Cables/], ['ROCE at Example and Sample was 18.2% and 21.4%.', /belongs to/], ['EXAMPLE reported revenue of ₹2,400 crore.', /belongs to Sample/]]));
});

describe('the right direction', () => {
  it('accepts correct directions', () => right([
    'ROCE fell from 23.1% to 21.4%.', 'ROCE fell to 21.4% from 23.1%.', 'ROCE was 21.4%, down from 23.1%.', 'Receivable days rose from 68 to 84.', 'Margin rose 2 percentage points to 18%.', 'The operating margin rose 2 percentage points, from 16% to 18%.', 'Gross bad loans improved from 2.6% to 2.1%.', 'Profit grew 6.25% after falling 8% a year earlier.',
    'ROCE did not rise: it was 21.4%, against 23.1% a year earlier.', 'Revenue growth slowed to 13%.', 'Debt to equity worsened from 0.48 to 0.62.',
  ]));
  it('rejects directions the figures contradict', () => wrong([
    ['ROCE rose from 23.1% to 21.4%.', /says "rose"/], ['ROCE fell from 21.4% to 23.1%.', /says "fell"/], ['ROCE rose from 21.4% to 23.1%.', /came after/], ['ROCE was 21.4%, up from 23.1%.', /says "up"/], ['Revenue declined in FY26, with a change of 13%.', /says "declined"/], ['Receivable days fell to 84 from 68.', /says "fell"/],
    ['ROCE improved to 21.4% from 23.1%.', /says "improved"/], ['Gross bad loans worsened from 2.6% to 2.1%.', /says "worsened"/], ['ROCE rose 21.4%.', /level of/], ['ROCE of 21.4% was above the 23.1% of the year before.', /says "above"/],
  ]));
});

describe('numbers from passages', () => {
  it('accepts the measure the passage gives', () => right(['Net interest margin was 3.42%.', 'NIM fell to 3.42% in FY26.', 'The order book was ₹1,250 crore.', 'Capex of ₹300 crore is planned for FY27.', 'EBITDA margin was 17.5%, against 16.2%.', 'Attrition was 14%.', 'About 14% of staff left.']));
  it('rejects another measure from the same passage', () => wrong([['Capex was ₹1,250 crore.', /does not appear with "Capex"/], ['EBITDA margin was 25.2%.', /EBITDA margin/], ['Revenue was ₹1,250 crore.', /"Revenue"/], ['Net interest margin was 14%.', /interest margin/i], ['Attrition was 3.42%.', /Attrition/]]));
});

it('prefers the longest name', () => {
  assert.deepEqual(findTerms('net interest margin and margin').map((t) => t.text), ['net interest margin', 'margin']);
  assert.deepEqual([...findTerms('Cash vs profit')[0].keys], ['ocf_to_net_income']);
});

/** Written without looking at the rules, to measure false alarms. Every sentence is true of the fixtures and cites everything we hold on the companies it is about. */
it('raises no false alarm on 25 ordinary, correct sentences', async () => {
  const ledger = new EvidenceLedger();
  const { market } = fakeDeps();
  for (const i of [EXAMPLE, BANK, US]) for (const p of await market.getMetrics(i.id, undefined, { limit: 4 })) ledger.addMetric(i, p);
  PASSAGES.forEach((p) => ledger.addPassage(p));
  ledger.setUserCompanies([EXAMPLE]);
  const citing = (text: string) => {
    const bank = /\bbank\b|provision coverage/i.test(text);
    ledger.subject = bank ? BANK.id : EXAMPLE.id;
    const about = new Set([...(bank ? [BANK.id] : [EXAMPLE.id]), ...(/Sample/.test(text) ? [US.id] : [])]);
    return [...[...ledger.facts.values()].filter((f) => about.has(f.company!.id)), ...[...ledger.passages.values()].filter((p) => about.has(p.passage.instrumentId!))].map((x) => x.id);
  };
  const good = [
    'Example Industries grew sales by 13.04% in FY26, but only 6.25% more profit followed.',
    'Cash from operations dropped to ₹310 crore even though net profit rose to ₹510 crore.',
    'The debt-to-equity ratio climbed from 0.31 in FY23 to 0.62 in FY26.',
    'ROCE has slid every year: 25.2%, 24.6%, 23.1% and now 21.4%.',
    'Customers are taking longer to pay; receivable days went up from 68 to 84.',
    'Free cash flow turned negative at -₹40 crore, compared with ₹110 crore the year before.',
    'Promoter pledge is 12.5%, up from 4% in FY25 and nil before that.',
    'With a Beneish M-Score of -1.62, the company is above the level that deserves a closer look.',
    'Interest cover, a measure of how easily profit pays the interest bill, was 6.1 times.',
    'Only 0.61 of each rupee of profit arrived as cash in FY26, down from 0.88.',
    'Example Bank kept a net interest margin of 3.42%, lower than the 3.61% of FY25.',
    'Example Bank’s gross bad loans eased to 2.1% from 2.6%, and net bad loans to 0.58% from 0.71%.',
    'The bank’s CASA ratio slipped to 38.5%, while its cost of funds rose to 5.4%.',
    'Provision coverage held steady at 72.4%.',
    'Sample Software’s revenue of $2.5 billion compares with $2.1 billion a year ago.',
    'Management plans to spend ₹300 crore on the Pune plant in FY27.',
    'One customer made up 34% of revenue, against 22% in the previous report.',
    'Net profit of ₹510 crore on revenue of ₹5,200 crore gives a net margin of 9.81%.',
    'Operating margin narrowed from 16% in FY23 to 14.2% in FY26, and ROCE followed, falling to 21.4%.',
    'The Piotroski score fell to 5 from 6, and Altman Z was 3.4.',
    'Profit growth was 6.25% in FY26, slower than the 9.09% of FY25.',
    'In FY25 the company made ₹480 crore of profit; in FY26 it made ₹510 crore.',
    'P/E was 38.2, higher than 31.5 a year earlier.',
    'Revenue rose from ₹4,600 crore to ₹5,200 crore, an increase of 13.04%.',
    'ROCE of 21.4% is well above Sample Software’s 18.2%.',
  ];
  const alarms = good.flatMap((text) => { const i = checkText({ where: '', text, citationIds: citing(text), requireCitation: true }, ledger); return i.length ? [`${text} -> ${i.map((x) => x.detail).join('; ')}`] : []; });
  assert.deepEqual(alarms, []);
});

describe('whose source it is', () => {
  const ledger = (subject: (typeof EXAMPLE)[]) => {
    const l = new EvidenceLedger();
    l.setUserCompanies(subject);
    [EXAMPLE, BANK, US].forEach((i) => l.addCompany(i));
    PASSAGES.forEach((p) => l.addPassage(p)); // p3 and p7: Example's auditor. p8: the bank.
    l.addPassage({ ...PASSAGES[0], chunkId: 'up', instrumentId: null, text: 'The plant will open next summer and hiring has begun.' }); // p9: an upload with no company
    l.addPassage({ ...PASSAGES[0], chunkId: 'names', text: 'We supply cables to Sample Software Inc under a long contract.' }); // p10
    return l;
  };
  const kinds = (text: string, ids: string[], subject = [EXAMPLE], title?: string) => checkText({ where: '', text, citationIds: ids, requireCitation: true, title }, ledger(subject)).map((i) => i.kind).filter((k) => k !== 'unsupported_claim'); // words are covered in claims.test.ts
  it('refuses a claim in words about another company', () => {
    assert.deepEqual(kinds('Example Bank’s auditor resigned.', ['p3']), ['wrong_company']);
    assert.deepEqual(kinds('Sample Software faces higher deposit costs.', ['p8'], [US, BANK]), ['wrong_company']);
    assert.deepEqual(kinds('Sample Software grew strongly.', ['p10']), ['wrong_company'], 'a mention is not evidence');
  });
  it('refuses a number from another company’s filing', () => {
    assert.ok(kinds('At Example Bank the largest customer accounted for 34% of revenue.', ['p2']).includes('wrong_company'));
    assert.ok(kinds('Example Industries saw its low-cost deposits fall to 38.5%.', ['p8']).includes('wrong_company'));
    assert.ok(kinds('The largest customer of Example Bank gave 34% of revenue, and deposit costs rose.', ['p2', 'p8']).includes('misattributed_number'));
  });
  it('uses the question or the section title when the sentence names nobody', () => {
    assert.deepEqual(kinds('The auditor resigned early.', ['p3']), []);
    assert.deepEqual(kinds('The auditor resigned early.', ['p3'], [BANK]), ['wrong_company']);
    assert.deepEqual(kinds('The auditor resigned early.', ['p3'], [BANK, EXAMPLE], 'Example Bank'), ['wrong_company']);
    assert.deepEqual(kinds('The auditor resigned early.', ['p3'], [BANK, EXAMPLE], 'Example Industries'), []);
  });
  it('accepts right owners, comparisons and a filing that names someone else', () => {
    assert.deepEqual(kinds('Example Industries lost its auditor, while Example Bank faces higher deposit costs.', ['p3', 'p8'], [EXAMPLE, BANK]), []);
    assert.deepEqual(kinds('The company supplies cables to Sample Software.', ['p10']), []);
    assert.deepEqual(kinds('A peer also reports pressure on deposits.', ['p8']), []);
  });
  it('lets an upload without a company speak only for the company the user picked', () => {
    assert.deepEqual(kinds('Example Industries will open the plant next summer.', ['p9']), []);
    assert.deepEqual(kinds('Example Bank will open the plant next summer.', ['p9']), ['wrong_company']);
    assert.deepEqual(kinds('Example Industries will open the plant next summer.', ['p9'], []), ['wrong_company']);
    assert.deepEqual(kinds('The plant will open next summer.', ['p9'], []), []);
  });
  it('is not confused by ordinary words that start company names', () => {
    const l = new EvidenceLedger();
    [EXAMPLE, { ...BANK, id: 'NSE:IHC', symbol: 'IHC', name: 'Indian Hotels' }].forEach((i) => l.addCompany(i));
    l.addPassage(PASSAGES[0]);
    assert.deepEqual(checkText({ where: '', text: 'Indian government customers paid late.', citationIds: ['p1'], requireCitation: true }, l), []);
  });
});

describe('what a bank owes', () => {
  const X = { id: 'NSE:XB', name: 'Exbank Limited', country: 'IN' as const };
  const owed = (id: string, what: string, key: string, value: number, year = 2025): [string, Fact] => [id, { id, label: `Exbank Limited: ${what}, ${periodLabel('ANNUAL', `${year}-03-31`)}`, value, unit: 'currency', currency: 'INR', source: 't', asOf: `${year}-03-31`, metricKeys: [key], company: X, periodEnd: `${year}-03-31`, periodType: 'ANNUAL' }];
  const facts = new Map([owed('bor', 'Borrowings', 'x:debt', 7.3e12), owed('dep', 'Deposits', 'x:deposits', 27.1e12), owed('dep24', 'Deposits', 'x:deposits', 23.8e12, 2024), owed('bor24', 'Borrowings', 'x:debt', 8e12, 2024)]);
  const said = (text: string, ...ids: string[]) => checkText({ where: '', text, citationIds: ids, requireCitation: true }, { facts, passages: new Map() }).map((i) => i.detail);
  it('keeps deposits and borrowings apart', () => {
    for (const [t, ...ids] of [['Exbank had borrowings of ₹7.3 lakh crore and deposits of ₹27.1 lakh crore.', 'bor', 'dep'], ['Exbank’s deposits rose to ₹27.1 lakh crore from ₹23.8 lakh crore.', 'dep', 'dep24'], ['Deposits made up ₹27.1 lakh crore of what Exbank owes.', 'dep'], ['Borrowings and deposits are separate.', 'dep', 'bor'], ['Deposits and debt are different.', 'dep', 'bor'], ['Exbank’s borrowings fell while its deposits rose.', 'dep', 'bor'], ['Customers keep ₹27.1 lakh crore of deposits with Exbank.', 'dep']]) assert.deepEqual(said(t, ...ids), [], t);
    for (const [t, ...ids] of [['Exbank had debt of ₹27.1 lakh crore.', 'dep'], ['Exbank had borrowings of ₹27.1 lakh crore.', 'dep'], ['Exbank had deposits of ₹7.3 lakh crore.', 'bor'], ['Exbank’s debt is its deposits.', 'dep'], ['Exbank had debt of ₹34.4 lakh crore.', 'bor', 'dep'], ['Exbank’s deposits fell to ₹27.1 lakh crore.', 'dep', 'dep24'], ['Exbank had debt of ₹27.1 lakh crore in deposits.', 'dep', 'bor'], ['Deposits are debt.', 'dep', 'bor'], ['Debt and deposits are the same.', 'dep', 'bor'], ['Exbank’s debt includes its deposits.', 'dep', 'bor'], ['Borrowings and deposits are both debt.', 'dep', 'bor'], ['Deposits, a separate kind of debt, rose.', 'dep', 'bor'], ['Borrowings and deposits together are its debt.', 'dep', 'bor'], ['Deposits and other borrowings rose.', 'dep', 'bor']]) assert.ok(said(t, ...ids).length, t);
  });
});
