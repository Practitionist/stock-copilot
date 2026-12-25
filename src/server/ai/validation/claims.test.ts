import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EvidenceLedger } from '../evidence/ledger.ts';
import { BANK, EXAMPLE, fakeDeps, PASSAGES } from '../testing/fixtures.ts';
import { checkText, cleanUncited } from './answer.ts';
import { gapSubject, safeTitle, SECTION_TITLES } from './uncited.ts';

const setup = async () => {
  const l = new EvidenceLedger(); const m = fakeDeps().market; l.setUserCompanies([EXAMPLE]);
  for (const i of [EXAMPLE, BANK]) for (const p of await m.getMetrics(i.id, undefined, { limit: 4 })) l.addMetric(i, p);
  PASSAGES.forEach((p) => l.addPassage(p));
  const f = (k: string, n = 0, c = EXAMPLE.id) => [...l.facts.values()].filter((x) => x.metricKeys![0] === k && x.company!.id === c)[n].id;
  l.addPassage({ ...PASSAGES[0], chunkId: 'clean', text: 'No case of fraud was reported during the year. The company has not defaulted on any loan.' }); // p9
  l.addPassage({ ...PASSAGES[0], chunkId: 'raid', text: 'The tax department carried out a search at two offices. The regulator is investigating a subsidiary.' }); // p10
  return { l, f };
};
const kinds = (l: EvidenceLedger, text: string, ids: string[]) => { l.subject = /\bbank\b|cushion|deposit/i.test(text) ? BANK.id : EXAMPLE.id; return checkText({ where: '', text, citationIds: ids, requireCitation: true }, l); };

describe('claims in words', () => {
  it('refuses what no cited source says', async () => {
    const { l, f } = await setup();
    const rows: [string, string[], string][] = [
      ['Its auditor resigned over suspected fraud.', [f('revenue')], 'serious_claim'],
      ['The company has never defaulted and has no pledged shares.', [f('revenue')], 'serious_claim'],
      ['Revenue was the highest in the industry.', [f('revenue')], 'unsupported_claim'],
      ['The auditor resigned after finding fraud.', ['p3'], 'serious_claim'],
      ['Promoters siphoned money out of the company.', ['p1'], 'serious_claim'],
      ['The accounts were manipulated.', [f('roce')], 'serious_claim'],
      ['The company is close to bankruptcy.', [f('debt_to_equity')], 'serious_claim'],
      ['Fraud was reported during the year.', ['p9'], 'serious_claim'],
      ['The company has defaulted on a loan.', ['p9'], 'serious_claim'],
      ['The regulator is not investigating anyone.', ['p10'], 'serious_claim'],
      ['Revenue grew because of strong exports.', [f('revenue'), f('revenue', 1)], 'unsupported_claim'],
      ['Revenue grew 13.04% in Europe.', [f('revenue_growth_yoy')], 'unsupported_claim'],
      ['The founder plans to retire.', [f('revenue')], 'unsupported_claim'],
      ['Management is honest and capable.', [f('roce')], 'unsupported_claim'],
      ['Debt is under control.', [f('revenue')], 'unsupported_claim'],
      ['ROCE is rising.', [f('roce'), f('roce', 1)], 'unsupported_claim'],
      ['Debt to equity is falling.', [f('debt_to_equity')], 'unsupported_claim'],
      ['The company won a large defence contract in Vietnam.', ['p1'], 'unsupported_claim'],
      ['Receivables rose because of floods at the warehouse.', ['p1'], 'unsupported_claim'],
    ];
    const passed = rows.filter(([t, ids, kind]) => !kinds(l, t, ids).some((i) => i.kind === kind)).map(([t]) => t);
    assert.deepEqual(passed, []);
  });
  it('accepts serious words when the cited passage says the same', async () => {
    const { l, f } = await setup();
    for (const [t, ids] of [['The statutory auditor resigned before completing the term.', ['p3']], ['No fraud was reported in the year.', ['p9']], ['The regulator is investigating a subsidiary.', ['p10']], ['The Beneish score is above the level that can point to manipulation.', [f('beneish_m')]]] as [string, string[]][]) assert.deepEqual(kinds(l, t, ids), [], t);
  });
  it('accepts ordinary explanations', async () => {
    const { l, f } = await setup();
    const rows: [string, string[]][] = [
      ['Receivables rose because two government customers paid late.', ['p1']],
      ['Higher volumes in cables pushed revenue up.', ['p1']],
      ['Management is planning to spend ₹300 crore on the Pune plant in FY27.', ['p1']],
      ['A single customer brings in 34% of revenue, so losing it would hurt results.', ['p2']],
      ['The price of copper is a risk to input costs.', ['p2']],
      ['The auditor left before the end of its term, and the new one gave an unmodified opinion.', ['p3']],
      ['The statutory auditor resigned mid-term.', ['p3']],
      ['The company runs four plants and power costs did not change.', ['p4']],
      ['Example Bank earned a thinner margin because deposits became costlier faster than loans.', ['p8']],
      ['At Example Bank, more unsecured loans turned bad.', ['p8']],
      ['ROCE has fallen for three years in a row.', [f('roce'), f('roce', 1), f('roce', 2), f('roce', 3)]],
      ['Debt is rising compared with shareholders’ money.', [f('debt_to_equity'), f('debt_to_equity', 1)]],
      ['Profit is growing, but less of it is arriving as cash.', [f('net_income'), f('net_income', 1), f('ocf_to_net_income'), f('ocf_to_net_income', 1)]],
      ['Customers now take 84 days to pay, up from 68.', [f('receivable_days'), f('receivable_days', 1)]],
      ['Promoters have used 12.5% of their shares as security for loans.', [f('promoter_pledge')]],
      ['The Beneish score has moved above the level that can point to manipulation.', [f('beneish_m')]],
      ['Free cash flow was negative at -₹40 crore, which means the business spent more than it brought in.', [f('fcf')]],
      ['The numbers show weaker returns and more debt.', [f('roce'), f('roce', 1), f('debt_to_equity'), f('debt_to_equity', 1)]],
      ['Revenue grew 13.04%, faster than profit at 6.25%.', [f('revenue_growth_yoy'), f('profit_growth_yoy')]],
      ['For every rupee of reported profit, only 0.61 came in as cash.', [f('ocf_to_net_income')]],
      ['Dependence on the largest customer rose from 22% to 34% of revenue.', ['p2', 'p6']],
      ['Slippages in unsecured lending went up at Example Bank.', ['p8']],
      ['Cash from operations fell to ₹310 crore even as sales increased.', [f('ocf'), f('ocf', 1), f('revenue'), f('revenue', 1)]],
      ['The company expects its capital spending to go to the Pune plant.', ['p1']],
      ['Cash from operations did not keep pace with profit.', [f('ocf'), f('ocf', 1), f('net_income'), f('net_income', 1)]],
      ['Government customers held back payments, which lifted receivables.', ['p1']],
      ['Example Industries gets a third of its sales from one buyer.', ['p2']],
      ['Low-cost deposits made up a smaller share of the total at Example Bank.', ['p8']],
      ['The bank set aside money for 72.4% of its bad loans.', [f('provision_coverage', 0, BANK.id)]],
      ['Its cushion of capital, at 16.8%, is slightly thinner than the 17.4% of a year ago.', [f('capital_adequacy', 0, BANK.id), f('capital_adequacy', 1, BANK.id)]],
      ['Operating margin has narrowed each year since FY23.', [f('operating_margin'), f('operating_margin', 1), f('operating_margin', 2), f('operating_margin', 3)]],
      ['The business is less able to cover its interest than it was.', [f('interest_cover'), f('interest_cover', 1)]],
      ['Seven of nine strength checks passed before; now five do.', [f('piotroski_f'), f('piotroski_f', 2)]],
      ['Nothing in the report explains why the auditor left early.', ['p3']],
      ['The two reports describe copper as a key cost risk in the same words.', ['p2', 'p6']],
      ['Capital spending guidance rose from ₹200 crore for FY26 to ₹300 crore for FY27.', ['p1', 'p5']],
      ['Profit after tax came to ₹510 crore on sales of ₹5,200 crore.', [f('net_income'), f('revenue')]],
      ['A P/E of 38.2 means buyers pay 38.2 rupees for each rupee of yearly profit.', [f('pe')]],
      ['Pledged promoter shares went from nil in FY24 to 12.5% in FY26.', [f('promoter_pledge'), f('promoter_pledge', 2)]],
      ['Higher borrowing and lower cash flow happened in the same year.', [f('debt_to_equity'), f('debt_to_equity', 1), f('ocf'), f('ocf', 1)]],
      ['Deposit costs moved up before loan yields did.', ['p8']],
      ['The cables segment sold more in both years.', ['p1', 'p5']],
      ['Sales kept climbing, yet each rupee of sales left less profit behind.', [f('revenue'), f('revenue', 1), f('net_margin'), f('net_margin', 1)]],
      ['Copper matters a lot to its costs.', ['p2']],
      ['Two government buyers paid late.', ['p1']],
      ['A new auditor signed off without any reservations.', ['p3']],
      ['Bad loans at the bank are shrinking.', [f('gross_npa', 0, BANK.id), f('gross_npa', 1, BANK.id)]],
      ['The bank pays 5.4% for its money, against 4.9% a year earlier.', [f('cost_of_funds', 0, BANK.id), f('cost_of_funds', 1, BANK.id)]],
      ['Free cash flow swung from ₹110 crore to -₹40 crore.', [f('fcf'), f('fcf', 1)]],
      ['The company still has work to do at the Pune plant.', ['p1']],
      ['Unsecured loans are the weak spot at the bank.', ['p8']],
      ['Net profit has risen every year in this period.', [f('net_income'), f('net_income', 1), f('net_income', 2), f('net_income', 3)]],
      ['The filing says little about how the capex will be funded.', ['p1']],
    ];
    const alarms = rows.flatMap(([t, ids]) => { const i = kinds(l, t, ids); return i.length ? [`${t} -> ${i.map((x) => x.detail).join('; ')}`] : []; });
    assert.deepEqual(alarms, []);
  });
});

describe('text without a citation', () => {
  it('allows only listed titles', () => {
    assert.equal(safeTitle('Promoters siphoned money', []), 'What the sources show');
    assert.equal(safeTitle('returns and margins', []), 'Returns and margins');
    assert.equal(safeTitle('Cash: Example Bank', ['Example Bank']), 'Cash: Example Bank');
    assert.equal(safeTitle('Cash: they are hiding it', ['Example Bank']), 'Cash');
    for (const t of SECTION_TITLES) assert.equal(safeTitle(t, []), t);
  });
  it('rebuilds gaps from a template and drops anything that says more', async () => {
    const { l } = await setup();
    const clean = (gaps: string[], followUps: string[] = []) => cleanUncited({ headline: '', headlineCitationIds: [], sections: [], gaps, followUps }, l, 'What is revenue by region?');
    assert.deepEqual(clean(['Revenue by region is not in the sources.']).gaps, ['Not in the sources we have: revenue by region.']);
    assert.deepEqual(clean(['The auditor resigned after finding fraud.', 'Proof of the fraud is not available.', 'The reason the promoter is hiding is not in the sources.']).gaps, []);
    assert.deepEqual(clean([], ['Why is the promoter under criminal investigation?', 'What changed in cash?', 'Fraud is likely.']).followUps, ['What changed in cash?']);
    assert.equal(gapSubject('Quarterly ROCE is not available.'), 'Quarterly ROCE');
    assert.equal(gapSubject('Margins fell.'), null);
    assert.equal(gapSubject('CASA ratio for Dr. Reddy’s is not in the sources.'), 'CASA ratio for Dr. Reddy’s');
    assert.equal(gapSubject('Revenue is up. Profit is not in the sources.'), null);
  });
});
