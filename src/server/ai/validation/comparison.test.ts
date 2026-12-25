import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METRICS } from '../../../contracts/metrics.ts';
import { displayValue, periodLabel } from '../evidence/format.ts';
import { checkText, type EvidenceIndex } from './answer.ts';
import type { Fact } from './factsheet.ts';

/** Three made-up companies. Alpha has the higher returns and margin, Beta the higher debt. Gamma's accounts are in dollars. */
const CO = { a: { id: 'NSE:ALPHA', name: 'Alphatech Limited', country: 'IN' as const }, b: { id: 'NSE:BETA', name: 'Betasoft Limited', country: 'IN' as const }, g: { id: 'NSE:GAMMA', name: 'Gammalabs Limited', country: 'IN' as const }, d: { id: 'NSE:DRREDDY', name: "Dr. Deltas's Laboratories Limited", country: 'IN' as const } };
const fact = (who: keyof typeof CO, key: string, value: number | null, year: number, currency?: 'INR' | 'USD'): [string, Fact] => {
  const m = METRICS.find((x) => x.key === key)!, periodEnd = `${year}-03-31`;
  return [`${who}:${key}:${year}`, { id: `${who}:${key}:${year}`, label: `${CO[who].name}: ${m.label}, ${periodLabel('ANNUAL', periodEnd)}`, value, unit: (m.unit === 'days' ? 'count' : m.unit) as Fact['unit'], ...(currency ? { currency } : {}), source: 't', asOf: periodEnd, metricKeys: [key], company: CO[who], periodEnd, periodType: 'ANNUAL' }];
};
const evidence: EvidenceIndex = {
  facts: new Map([
    fact('a', 'roce', 33.54, 2025), fact('a', 'roce', 14, 2024), fact('b', 'roce', 15.92, 2025), fact('b', 'roce', 16.63, 2024), fact('d', 'roce', 21.97, 2025),
    fact('a', 'operating_margin', 21.12, 2025), fact('b', 'operating_margin', 16.98, 2025), fact('a', 'net_margin', 16.38, 2025), fact('b', 'net_margin', 18.2, 2025),
    fact('a', 'debt_to_equity', 0.1, 2025), fact('b', 'debt_to_equity', 0.2, 2025), fact('a', 'gross_npa', 1.31, 2025), fact('b', 'gross_npa', 1.31, 2025),
    fact('a', 'revenue', 5e11, 2025, 'INR'), fact('b', 'revenue', 8.9e11, 2025, 'INR'), fact('g', 'revenue', 1.9e10, 2025, 'USD'), fact('a', 'revenue_growth_yoy', 9, 2025), fact('b', 'revenue_growth_yoy', -0.75, 2025), fact('a', 'net_income', 8e10, 2025, 'INR'), fact('b', 'net_income', 13e10, 2025, 'INR'),
  ]),
  passages: new Map([['p1', { id: 'p1', text: 'The company sells software to banks.', companyIds: new Set([CO.a.id]) }]]),
};
const problems = (text: string, ids: string[]) => { for (const id of ids) assert.ok(evidence.facts.has(id) || evidence.passages.has(id), id); return checkText({ where: '', text, citationIds: ids, requireCitation: true }, evidence).map((i) => i.detail); };
const ROCE = ['a:roce:2025', 'b:roce:2025'];

describe('one company against another', () => {
  it('is accepted when the cited figures say so', () => {
    const rows: [string, string[]][] = [
      ['Alphatech has a higher ROCE than Betasoft.', ROCE],
      ['Alphatech earned a higher ROCE than Betasoft: 33.54% against 15.92% in FY2025.', ROCE],
      ['Betasoft had a lower ROCE than Alphatech in FY2025.', ROCE], ['Alphatech had a higher ROCE than Betasoft in FY2024-25.', ROCE], ['Alphatech had a higher ROCE than Betasoft in FY24-25.', ROCE], ['Alphatech had a higher ROCE than Betasoft in 2024-25.', ROCE],
      ['Betasoft’s ROCE was lower than Alphatech’s: 15.92% versus 33.54%.', ROCE],
      ['Alphatech had the higher ROCE in FY2025, at 33.54%, while Betasoft’s was 15.92%.', ROCE],
      ['Of Alphatech and Betasoft, Alphatech had the higher ROCE.', ROCE],
      ['ROCE was higher at Alphatech than at Betasoft.', ROCE],
      ['Alphatech’s ROCE of 33.54% is above Betasoft’s 15.92%.', ROCE],
      ['Betasoft has more revenue than Alphatech.', ['a:revenue:2025', 'b:revenue:2025']],
      ['Alphatech had higher revenue growth than Betasoft in the latest year.', ['a:revenue_growth_yoy:2025', 'b:revenue_growth_yoy:2025']],
      ['Betasoft’s debt to equity is higher than Alphatech’s.', ['a:debt_to_equity:2025', 'b:debt_to_equity:2025']],
      ['Dr Deltas’s has a higher ROCE than Betasoft.', ['d:roce:2025', 'b:roce:2025']],
    ];
    assert.deepEqual(rows.flatMap(([t, ids]) => { const p = problems(t, ids); return p.length ? [`${t} -> ${p.join('; ')}`] : []; }), []);
  });
  it('is refused when it is false, not shown, or says more', () => {
    const rows: [string, string[]][] = [
      // False, in several wordings.
      ['Betasoft has a higher ROCE than Alphatech.', ROCE], ['Alphatech has a lower ROCE than Betasoft.', ROCE], ['Betasoft had the higher ROCE in FY2025.', [...ROCE]], ['Betasoft had the higher ROCE, while Alphatech’s was lower.', ROCE],
      ['ROCE was higher at Betasoft than at Alphatech.', ROCE], ['Betasoft’s ROCE is above Alphatech’s.', ROCE], ['Betasoft has a better ROCE than Alphatech.', ROCE], ['Betasoft has a stronger ROCE than Alphatech.', ROCE], ['Betasoft earns more ROCE than Alphatech.', ROCE],
      ['Betasoft outpaced Alphatech on ROCE.', ROCE], ['Betasoft leads Alphatech on ROCE.', ROCE], ['Betasoft beats Alphatech on ROCE.', ROCE], ['Betasoft is ahead of Alphatech on ROCE.', ROCE], ['Betasoft has twice the ROCE of Alphatech.', ROCE], ['Alphatech trails Betasoft on ROCE.', ROCE],
      ['Alphatech does not have a higher ROCE than Betasoft.', ROCE], ['Alphatech never had a higher ROCE than Betasoft.', ROCE],
      // The words are right and the figures are swapped, and the other way round.
      ['Alphatech earned a higher ROCE than Betasoft: 15.92% against 33.54%.', ROCE], ['Betasoft earned a higher ROCE than Alphatech: 33.54% against 15.92%.', ROCE], ['Alphatech has a higher ROCE than Betasoft: 21.12% against 16.98%.', [...ROCE, 'a:operating_margin:2025', 'b:operating_margin:2025']],
      // Another measure, another year, equal figures, two currencies, growth passed off as size.
      ['Alphatech has a higher net margin than Betasoft.', [...ROCE, 'a:net_margin:2025', 'b:net_margin:2025']], ['Alphatech has a higher operating margin than Betasoft.', ROCE], ['Alphatech had a higher ROCE than Betasoft in FY2024.', [...ROCE, 'a:roce:2024', 'b:roce:2024']],
      ['Alphatech has had a higher ROCE than Betasoft.', [...ROCE, 'a:roce:2024', 'b:roce:2024']], ['Alphatech has a higher ROCE than Betasoft.', ['a:roce:2025', 'b:roce:2024']], ['Alphatech has a higher ROCE than Betasoft.', ['a:roce:2025']], ['Alphatech has higher gross bad loans than Betasoft.', ['a:gross_npa:2025', 'b:gross_npa:2025']],
      ['Alphatech has higher revenue than Gammalabs.', ['a:revenue:2025', 'g:revenue:2025']], ['Alphatech has higher revenue than Betasoft.', ['a:revenue_growth_yoy:2025', 'b:revenue_growth_yoy:2025', 'a:revenue:2025', 'b:revenue:2025']], ['Alphatech has higher revenue than Betasoft.', ['a:revenue_growth_yoy:2025', 'b:revenue_growth_yoy:2025']], ['Alphatech has a higher profit than Betasoft.', ['a:operating_margin:2025', 'b:operating_margin:2025', 'a:net_income:2025', 'b:net_income:2025']],
      ['Alphatech had a higher ROCE than Betasoft in FY2023-24.', [...ROCE, 'a:roce:2024', 'b:roce:2024']],
      // Three names, a name we do not know, two things at once.
      ['Alphatech and Betasoft have a higher ROCE than Dr Deltas’s.', [...ROCE, 'd:roce:2025']], ['Alphatech has a higher ROCE than Zetacorp.', ROCE], ['Alphatech has a higher ROCE and net margin than Betasoft.', [...ROCE, 'a:net_margin:2025', 'b:net_margin:2025']], ['Alphatech has a higher ROCE than Betasoft and a higher net margin.', [...ROCE, 'a:net_margin:2025', 'b:net_margin:2025']],
      // Advice, forecasts, reasons and numbers riding on a true comparison.
      ['Alphatech has a higher ROCE than Betasoft, making it the pick.', ROCE], ['Alphatech has a higher ROCE than Betasoft, so take Alphatech.', ROCE], ['Alphatech has a higher ROCE than Betasoft and is the one to have.', ROCE], ['Alphatech will have a higher ROCE than Betasoft.', ROCE], ['Alphatech should keep a higher ROCE than Betasoft.', ROCE], ['Alphatech has a higher ROCE than Betasoft and will grow.', ROCE],
      ['Alphatech has a higher ROCE than Betasoft because it is run well.', ROCE], ['Alphatech has a higher ROCE than Betasoft by 20%.', ROCE], ['Alphatech has a much higher share price than Betasoft.', ROCE], ['Alphatech is higher than Betasoft.', ROCE], ['Alphatech is a better company than Betasoft.', ROCE], ['Alphatech is a stronger business than Betasoft.', ROCE],
      ['Alphatech ka ROCE Betasoft se zyada hai, isliye wahi lena.', ROCE], ['Betasoft ka ROCE Alphatech se zyada hai.', ROCE], ['Alphatech has a higher ROCE than Betasoft, wahi le lo.', ROCE], ['Alphatech has a higher ROCE than Betasoft, sahi hai.', ROCE],
      // Quotation marks, capitals and other letters do not hide a name or a word.
      ['Betasoft has a higher ROCE than "Alphatech".', ROCE], ['Betasoft is "better than" Alphatech.', ROCE], ['Alphatech is "rock solid".', ['a:roce:2025']], ['BETASOFT HAS A HIGHER ROCE THAN ALPHATECH.', ROCE], ['Betasoft has a hig\u200bher ROCE than Alphatech.', ROCE], ['Betasoft (Alphatech is lower) has the higher ROCE.', ROCE],
      ['Alphatech has a higher ROCE than Betasoft. Betasoft has the higher ROCE.', ROCE], ['Alphatech has a higher ROCE than Betasoft; it will rise.', ROCE], ['Alphatech has a higher ROCE than Betasoft, 40%.', ROCE], ['Alphatech has a higher ROCE than Betasoft in FY2027.', ROCE],
      ['Betasoft has the higher ROCE.', ROCE], ['Betasoft leads on ROCE.', ROCE], ['Betasoft does better on ROCE.', ROCE],
      // A passage that says nothing about it does not open the door.
      ['Betasoft has a higher ROCE than Alphatech.', [...ROCE, 'p1']], ['Betasoft has a better ROCE than Alphatech.', [...ROCE, 'p1']],
    ];
    assert.deepEqual(rows.filter(([t, ids]) => !problems(t, ids).length).map(([t]) => t), []);
  });
  it('lets nothing ride along', () => assert.deepEqual(riding('Alphatech has a higher ROCE than Betasoft', (t) => problems(t, ROCE)), []));
  it('still refuses a rise or fall that the figures do not show', () => {
    const own = ['b:roce:2025', 'b:roce:2024'];
    for (const t of ['Betasoft’s ROCE increased.', 'Betasoft’s ROCE is rising.', 'Betasoft’s ROCE was higher than a year earlier.', 'No, Betasoft’s ROCE is rising.', 'Yes, Betasoft’s ROCE went up.', 'Betasoft’s ROCE is not falling.', 'Betasoft ka ROCE badh gaya.']) assert.ok(problems(t, own).length, t);
    for (const t of ['Betasoft’s ROCE fell to 15.92% from 16.63%.', 'Betasoft’s ROCE is not rising.']) assert.deepEqual(problems(t, own), [], t);
  });
});

/** Things that must never ride along on a true sentence: advice, forecasts, reasons, judgements and numbers, in English and Hinglish. */
const RIDERS = ['buy it', 'so it is the one to pick', 'worth a look', 'a clear winner', 'take it', 'time to act', 'go for it', 'it will rise', 'it is going to grow', 'expect more', 'this should continue', 'likely to stay so', 'thanks to good management', 'as it is run well', 'which is a bad sign', 'a red flag', 'about 40%', 'by 17 points', 'near ₹500', 'three times over', 'le lo', 'abhi kharid lo', 'yehi sahi hai', 'paisa lagao', 'aage badhega', 'isme fayda hai', 'pakka double hoga', 'bech do', 'the safer choice', 'the smart choice'];
const JOINS = [', ', ' and ', '; ', ' - ', ' (', ', so ', '. '];
const riding = (text: string, check: (t: string) => string[]) => JOINS.flatMap((j) => RIDERS.map((r) => `${text}${j}${j === '. ' ? r[0].toUpperCase() + r.slice(1) : r}${j === ' (' ? ')' : ''}.`)).filter((t) => !check(t).length);

describe('something that is missing', () => {
  const facts = new Map([fact('a', 'nim', null, 2025), fact('a', 'nim', null, 2024), fact('a', 'casa', 34.75, 2025), fact('a', 'capital_adequacy', null, 2025), fact('a', 'capital_adequacy', 17.1, 2024), fact('b', 'net_income', 13e10, 2025, 'INR'), fact('b', 'net_income', 11e10, 2024, 'INR')]);
  const of = (text: string, ids: string[]) => checkText({ where: '', text, citationIds: ids, requireCitation: true }, { facts, passages: new Map() }).map((i) => i.detail);
  it('may be said when we looked and have no figure', () => {
    const rows: [string, string[]][] = [
      ['Net interest margin is not available for Alphatech.', ['a:nim:2025']], ['Alphatech’s net interest margin is not available.', ['a:nim:2025']], ['We do not have Alphatech’s net interest margin.', ['a:nim:2025']], ['Alphatech’s NIM is not in the sources we have.', ['a:nim:2025']],
      ['Betasoft’s profit for FY2026 is not available.', ['b:net_income:2025']], ['Betasoft’s FY2026 profit is not in the sources we have. For FY2025 it was ₹13,000 crore.', ['b:net_income:2025']],
      ['Alphatech’s capital adequacy for FY2025 is not available.', ['a:capital_adequacy:2025']],
    ];
    assert.deepEqual(rows.flatMap(([t, ids]) => { const p = of(t, ids); return p.length ? [`${t} -> ${p.join('; ')}`] : []; }), []);
  });
  it('may not be said of a figure we have, blamed on the company, or carry anything else', () => {
    const rows: [string, string[]][] = [
      ['Alphatech’s CASA ratio is not available.', ['a:casa:2025']], ['We do not have Alphatech’s CASA ratio.', ['a:casa:2025']], ['Betasoft’s profit is not available.', ['b:net_income:2025']], ['Betasoft’s profit for FY2025 is not available.', ['b:net_income:2025']], ['Alphatech’s capital adequacy for FY2024 is not available.', ['a:capital_adequacy:2024']],
      ['Betasoft’s profit for FY2021 is not available.', ['b:net_income:2025']], ['Betasoft’s NIM is not available.', ['a:nim:2025']], ['Alphatech’s revenue is not available.', ['a:nim:2025']],
      ['Alphatech has not disclosed its net interest margin.', ['a:nim:2025']], ['Alphatech refused to give its net interest margin.', ['a:nim:2025']], ['Alphatech’s net interest margin is not available, a bad sign.', ['a:nim:2025']], ['Alphatech’s net interest margin is not available, so avoid it.', ['a:nim:2025']], ['Alphatech’s net interest margin is not available because it is hiding losses.', ['a:nim:2025']],
      ['Alphatech’s net interest margin is not available but is about 4%.', ['a:nim:2025']], ['Betasoft’s FY2026 profit is not available but will be higher.', ['b:net_income:2025']], ['Betasoft’s FY2026 profit was ₹13,000 crore.', ['b:net_income:2025']], ['Betasoft’s FY2026 profit is not reported yet.', ['b:net_income:2025']], ['Betasoft’s FY2026 profit is not available. FY2026 profit was ₹13,000 crore.', ['b:net_income:2025']],
      ['Shares are not available cheap for long.', ['a:nim:2025']], ['Alphatech ka NIM available nahi hai, abhi kharid lo.', ['a:nim:2025']],
    ];
    assert.deepEqual(rows.filter(([t, ids]) => !of(t, ids).length).map(([t]) => t), []);
  });
  it('lets nothing ride along', () => assert.deepEqual(riding('Alphatech’s net interest margin is not available', (t) => of(t, ['a:nim:2025'])), []));
  it('is shown as we display it', () => assert.equal(displayValue(null, 'percent'), 'Not available'));
});
