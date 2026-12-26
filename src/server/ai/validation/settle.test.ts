import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Answer } from '../../../contracts/copilot.ts';
import { METRICS } from '../../../contracts/metrics.ts';
import { periodLabel } from '../evidence/format.ts';
import { blockKey, cleanUncited, heldAfterAll, validateAnswer, type EvidenceIndex } from './answer.ts';
import { companyFinder } from './binding.ts';
import { withoutDefinitions, withoutDenial } from './explain.ts';
import type { Fact } from './factsheet.ts';
import { clausesOf, holds } from './missing.ts';
import { leadWithNewest, movedToGaps, sayFacts, settle, withHeld } from './settle.ts';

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
    // A source that has no figure cannot show a move.
    for (const t of ['Homebank’s net interest margin rose.', 'Homebank’s net interest margin shrank.', 'Homebank’s net interest margin soared.', 'Net interest margin widened.']) assert.ok(!validateAnswer({ ...answer(t, [NIM]), sections: [{ title: 'Cash', blocks: [{ text: t, citationIds: [NIM] }] }] }, evidence).ok, t);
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
    assert.equal(withoutDefinitions('Betasoft’s operating margin (EBIT, the share of revenue left after running costs) was 21.12%.', find), 'Betasoft’s operating margin was 21.12%.');
    for (const t of ['Betasoft’s operating margin (a year earlier) was 20.66%.', 'Operating margin, the year before, was 20.66%.', 'Net profit (before one-off costs) was ₹10,000 crore.', 'Net profit, the last quarter, was ₹10,000 crore.', 'Operating margin (previous year) was 20.66%.', 'Revenue (excluding other sales) was ₹10,000 crore.', 'Betasoft’s operating margin (up from 20.66%) was 21.12%.', 'Operating margin is falling at Betasoft.', 'Net profit, the best since 2020, rose.']) assert.equal(withoutDefinitions(t, find), t);
  });
  it('are a wrong figure of the question that is denied, and never one that is claimed', () => {
    const facts = [evidence.facts.get(OM)!];
    assert.equal(withoutDenial('Betasoft’s operating margin was 21.12%, not 45%.', 'Was it 45%?', facts), 'Betasoft’s operating margin was 21.12%.');
    for (const t of ['Betasoft’s operating margin was 45%.', 'Betasoft’s operating margin was 45%, not 21.12%.', 'It was 21.12%, not 30%.']) assert.equal(withoutDenial(t, 'Was it 45%?', facts), t);
  });
});
describe('a missing period', () => {
  // Profit: a figure for FY2025, none for FY2026, and one for the last quarter of FY2025. Revenue: only that quarter.
  const NI6: Fact = { ...evidence.facts.get('NSE:BETA:net_income:2025')!, id: 'n6', value: null, label: 'Betasoft Limited: Net profit, year to 31 March 2026', periodEnd: '2026-03-31' };
  const quarter = (key: string, label: string): Fact => ({ ...evidence.facts.get('NSE:BETA:net_income:2025')!, id: `q-${key}`, label: `Betasoft Limited: ${label}, quarter to 31 March 2025`, value: 2e10, metricKeys: [key], periodType: 'QUARTER' });
  const more: EvidenceIndex = { ...evidence, facts: new Map([...evidence.facts, ['n6', NI6], ['q-net_income', quarter('net_income', 'Net profit')], ['q-revenue', quarter('revenue', 'Revenue')]]) };
  const NI = 'NSE:BETA:net_income:2025';
  const clean = (list: string[], over: Partial<Answer> = {}) => cleanUncited({ headline: '', headlineCitationIds: [], sections: [], gaps: list, followUps: [], ...over }, more, 'What were the annual and quarterly revenue and net profit of Betasoft?').gaps;
  it('is only filled by a figure of that very kind of period and that end', () => {
    assert.deepEqual(clean(['Annual revenue for Betasoft for FY2025 is not in the sources.']), ['Not in the sources we have: annual revenue for Betasoft for FY2025.']);
    assert.deepEqual(clean(['Annual revenue for Betasoft is not in the sources.']).length, 1);
    assert.deepEqual(clean(['Net profit for Betasoft for the quarter to 31 December 2024 is not in the sources.']).length, 1);
    assert.deepEqual(clean(['Net profit for Betasoft for Q3 FY2025 is not in the sources.']).length, 1);
    for (const held of ['Annual net profit for Betasoft for FY2025 is not in the sources.', 'Net profit for Betasoft for the quarter to 31 March 2025 is not in the sources.', 'Net profit for Betasoft for Q4 FY2025 is not in the sources.', 'Quarterly revenue for Betasoft is not in the sources.', 'Net profit for Betasoft is not in the sources.']) assert.deepEqual(clean([held]), [], held);
  });
  it('is the only one named when others of the same note are there', () => assert.deepEqual(clean(['Net profit for Betasoft for FY2025 and FY2027 is not in the sources.']), ['Not in the sources we have: net profit for Betasoft for FY2027.']));
  it('of one measure is one note, and no year is named when we have none and nobody asked for one', () => {
    const lacks = (list: string[], question: string) => cleanUncited({ headline: '', headlineCitationIds: [], sections: [], gaps: list, followUps: [] }, more, question).gaps;
    const list = ['FY2025', 'FY2024', 'FY2023'].map((y) => `ROCE for Betasoft for ${y} is not in the sources.`);
    assert.deepEqual(lacks(list, 'What is the ROCE?'), ['Not in the sources we have: ROCE for Betasoft.']);
    assert.deepEqual(lacks(list, 'What was the ROCE from FY2023 to FY2025?'), ['Not in the sources we have: ROCE for Betasoft for FY2025, FY2024 and FY2023.']);
    assert.deepEqual(lacks(['P/E for Betasoft is not in the sources.'], 'What is the P/E?'), ['Not in the sources we have: P/E for Betasoft.']);
  });
  it('is not a repeat of another missing period, or of less than was asked', () => {
    const said = { headline: 'Betasoft’s net profit is not available for the year to 31 March 2026.', headlineCitationIds: ['n6'] };
    assert.deepEqual(clean(['Net profit for Betasoft for FY2026 is not in the sources.'], said), []);
    assert.deepEqual(clean(['Net profit for Betasoft for FY2027 is not in the sources.'], said).length, 1);
    assert.deepEqual(cleanUncited({ ...said, sections: [], gaps: ['Net profit by region for Betasoft for FY2026 is not in the sources.'], followUps: [] }, more, 'Net profit by region?').gaps.length, 1);
  });
  it('is said beside the figure of the year before when a sentence is written again', () => {
    const text = 'Betasoft’s net profit was a splendid ₹10,000 crore in FY2025, and the FY2026 figure is not available.';
    const s = settle(answer(text, [NI, 'n6']), more, new Set(['headline']), blockKey);
    assert.equal(s.headline, 'Betasoft’s net profit was ₹10,000 crore in the year to 31 March 2025. Betasoft’s net profit is not available for the year to 31 March 2026.');
    assert.equal(sayFacts([more.facts.get(NIM)!], { measures: 1, years: 1 }, more.facts.values())!.text, 'Homebank’s net interest margin is not available.');
  });
  it('stays the answer to "the latest": an older figure is not newer', () => {
    const latest = { ...answer('Betasoft’s net profit is not available for the year to 31 March 2026.', ['n6']) };
    assert.equal(leadWithNewest(latest, more, 'What is the latest net profit?'), latest);
  });
  it('goes with the note when a sentence moves to the gaps', () => {
    const block = (text: string) => movedToGaps({ ...answer('Betasoft’s operating margin was 21.12%.', [OM]), sections: [{ title: 'Cash', blocks: [{ text, citationIds: [] }] }] }, more).gaps;
    assert.deepEqual(block('Net profit for Betasoft in FY2026 is not in the sources.'), ['Net profit for Betasoft in FY2026 is not in the sources.']);
    assert.deepEqual(block('The net profit of Betasoft for the quarter to 31 December 2024 is not in the sources.'), ['net profit for Betasoft for the quarter to 31 December 2024 is not in the sources.']);
  });
  it('is kept as a note when a refused sentence with a source spoke of a year nobody has', () => {
    const text = 'Betasoft’s net profit for FY2010 is sadly not in the sources we were given.';
    const s = settle({ ...answer('Betasoft’s operating margin was 21.12%.', [OM]), sections: [{ title: 'Cash', blocks: [{ text: 'Betasoft’s operating margin was 21.12%.', citationIds: [OM] }, { text, citationIds: [NI] }] }] }, more, new Set([blockKey(0, 1)]), blockKey);
    assert.equal(s.sections[0].blocks.length, 1);
    assert.match(s.gaps.join(), /net profit for Betasoft for FY2010/);
  });
  it('knows a named quarter only where years end in March', () => {
    const us = [{ ...quarter('revenue', 'Revenue'), company: { ...B, country: 'US' as const } }], [clause] = clausesOf('revenue for Q4 FY2025', () => []);
    assert.equal(holds(us, clause), false);
  });
});
describe('a sentence about two things', () => {
  const find = companyFinder([B, H]), read = (t: string) => clausesOf(t, find).map((c) => [c.key ?? c.term.text, c.who.map((w) => w.id.slice(4)).join('+'), c.span.ends.map((e) => e.year).join('+'), c.missing].join(' '));
  const fact = (id: string, key: string, label: string, value: number | null, year = 2025): Fact => ({ ...evidence.facts.get(OM)!, id, metricKeys: [key], value, label: `Betasoft Limited: ${label}, year to 31 March ${year}`, periodEnd: `${year}-03-31` });
  const more = (...facts: Fact[]): EvidenceIndex => ({ ...evidence, facts: new Map([...evidence.facts, ...facts.map((f) => [f.id, f] as const)]) });
  const ok = (text: string, citationIds: string[], e = evidence) => validateAnswer({ ...answer(text, citationIds), sections: [{ title: 'Cash', blocks: [{ text, citationIds }] }] }, e).ok;
  it('is cut into measure, company and period, and shares only what one side leaves out', () => {
    assert.deepEqual(read('Net profit for Betasoft for FY2024 and gross bad loans for Homebank for FY2025 are not in the sources.'), ['net_income BETA 2024 true', 'gross_npa HB 2025 true']);
    assert.deepEqual(read('Homebank’s net interest margin and gross bad loans are not available for FY2025.'), ['nim HB 2025 true', 'gross_npa HB 2025 true']);
    assert.deepEqual(read('Betasoft’s operating margin rose, but its net profit is not available.'), ['operating_margin BETA  false', 'net_income BETA  true']);
    assert.deepEqual(read('The operating margin of Betasoft and Homebank is not available for FY2024 and FY2025.'), ['operating_margin BETA+HB 2024+2025 true']);
    assert.deepEqual(read('Betasoft and Homebank’s net profit was ₹10 crore in FY2025.'), ['net_income BETA+HB 2025 false']);
  });
  it('becomes one note for each of them, each true or not by itself', () => {
    const { gaps } = cleanUncited({ headline: '', headlineCitationIds: [], sections: [], gaps: ['Net profit for Betasoft for FY2025 and gross bad loans for Homebank for FY2021 are not in the sources.'], followUps: [] }, evidence, 'Net profit of Betasoft and gross bad loans of Homebank?');
    assert.deepEqual(gaps, ['Not in the sources we have: gross bad loans for Homebank for FY2021.']);
  });
  it('may say that one measure moved and another is missing', () => {
    const e = more(fact('fcf', 'fcf', 'Free cash flow', null));
    assert.ok(ok('Betasoft’s operating margin rose, but free cash flow is not available.', [OM, OM4, 'fcf'], e));
    for (const t of ['Betasoft’s operating margin rose, but free cash flow is not available, so take it.', 'Betasoft’s operating margin rose, but net profit is not available.'])  assert.ok(!ok(t, [OM, OM4, 'fcf', 'NSE:BETA:net_income:2025'], e), t);
    for (const t of ['Betasoft’s free cash flow rose, but its operating margin is not available.', 'Betasoft’s free cash flow rose.', 'Betasoft’s operating margin and free cash flow rose.', 'Betasoft’s operating margin rose, and free cash flow climbed.']) assert.ok(!ok(t, [OM, OM4, 'fcf'], e), t);
  });
  it('knows profit from profit margin and profit growth', () => {
    const e: EvidenceIndex = { ...evidence, facts: new Map([fact('nm', 'net_margin', 'Net margin', 11), fact('pg', 'profit_growth_yoy', 'Profit growth (YoY)', 6)].map((f) => [f.id, f])) };
    assert.equal(cleanUncited({ headline: '', headlineCitationIds: [], sections: [], gaps: ['Net profit for Betasoft for FY2025 is not in the sources.'], followUps: [] }, e, 'What was the net profit?').gaps.length, 1);
  });
  it('keeps its good sentence, with the source of what our code adds', () => {
    const text = 'Betasoft’s operating margin was 21.12%. Homebank’s gross bad loans are sadly nowhere to be seen, so they are not in the sources.';
    const s = settle({ ...answer(text, [OM]), sections: [{ title: 'Cash', blocks: [{ text, citationIds: [OM] }] }] }, evidence, new Set([blockKey(0, 0)]), blockKey);
    assert.equal(s.sections[0].blocks[0].text, 'Betasoft’s operating margin was 21.12%. Homebank’s gross bad loans were 1.31% in the year to 31 March 2025, against 1.22% in the year to 31 March 2024.');
    assert.deepEqual(s.sections[0].blocks[0].citationIds, [OM, 'NSE:HB:gross_npa:2025', 'NSE:HB:gross_npa:2024']);
  });
  it('leads with the newest of each measure', () => {
    const mixed = answer('Betasoft’s operating margin was 21.12% in FY2025. Its net profit was ₹9,000 crore in FY2024.', [OM, 'NSE:BETA:net_income:2024']);
    assert.equal(leadWithNewest(mixed, evidence, 'How is it doing?').headline, 'Betasoft’s operating margin was 21.12% in the year to 31 March 2025. Betasoft’s net profit was ₹10,000 crore in the year to 31 March 2025.');
    const current = answer('Betasoft’s operating margin was 21.12%, against 20.66% a year earlier.', [OM, OM4]);
    assert.equal(leadWithNewest(current, evidence, 'How is it doing?'), current);
  });
  it('does not take a number of one measure for that of another', () => {
    const gross = fact('gm', 'gross_margin', 'Gross margin', 21.12), e = more(gross), a = answer('Betasoft’s operating margin was 21.12%.', [OM, 'gm']);
    assert.match(JSON.stringify(withHeld(a, [gross], e).sections), /gross margin was 21\.12%/);
    assert.equal(withHeld(a, [evidence.facts.get(OM)!], e), a);
  });
});
describe('a question about a person’s own document', () => {
  const papers: EvidenceIndex = { ...evidence, aboutDocuments: true, passages: new Map([['p1', { id: 'p1', text: 'Betasoft opened a plant.', companyIds: new Set([B.id]) }]]) }, note = 'Operating margin for Betasoft for FY2025 is not in the document.', question = 'What is the operating margin?';
  it('keeps the note of what the document lacks, although our database has that figure', () => {
    const gaps = (e: EvidenceIndex) => cleanUncited({ headline: '', headlineCitationIds: [], sections: [], gaps: [note], followUps: [] }, e, question).gaps;
    assert.deepEqual([gaps(papers), gaps(evidence)], [['Not in the sources we have: operating margin for Betasoft for FY2025.'], []]);
    assert.deepEqual([heldAfterAll([note], papers, question).length, heldAfterAll([note], evidence, question).length], [0, 1]);
  });
  it('never puts our figure where a sentence said that the document has none', () => {
    const text = 'Betasoft’s operating margin is not available for FY2025.', failed = new Set([blockKey(0, 0)]), a = { ...answer(text, ['p1']), sections: [{ title: 'What the filings say', blocks: [{ text, citationIds: ['p1'] }] }] };
    assert.doesNotMatch(JSON.stringify(settle(a, papers, failed, blockKey)), /21\.12/);
    assert.match(JSON.stringify(settle(a, evidence, failed, blockKey)), /21\.12/);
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
