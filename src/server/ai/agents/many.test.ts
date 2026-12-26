import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InstrumentRef, MetricPoint } from '../../../contracts/index.ts';
import { CopilotSession, type CopilotInput } from './session.ts';
import { buildFactsOnly } from '../evidence/facts-only.ts';
import { factsOnly, ledWith, runCopilot, withoutRepeats } from './copilot.ts';
import { EvidenceLedger } from '../evidence/ledger.ts';
import { fakeDeps } from '../testing/fixtures.ts';
import { mockRuntime } from '../testing/mock-model.ts';
import { checkText } from '../validation/answer.ts';
import { changeHeadline, lackingNotes, withCore, gatherMany, loadMany, needsNoTools, readyFor } from './many.ts';
import type { AiDeps } from '../types.ts';

const bank = (id: string): InstrumentRef => ({ id: `NSE:${id}`, symbol: id, exchange: 'NSE', name: `${id.charAt(0)}${id.slice(1).toLowerCase()} Bank Limited`, country: 'IN', sector: null, currency: 'INR', entityType: 'BANK', coverage: true } as unknown as InstrumentRef);
const NET: Record<string, [number, number | null][]> = { ALPHA: [[2022, 0.32], [2025, 0.43], [2026, 0.38]], BETA: [[2022, 1.53], [2025, 0.53], [2026, 0.48]], GAMMA: [[2022, 0.76], [2025, 0.39], [2026, 0.33]], DELTA: [[2022, 0.64], [2025, 0.31], [2026, 0.25]], OMEGA: [[2025, 0.9], [2026, 0.7]] };
let calls = 0;
const deps = { market: { getMetrics: async (id: string, keys: string[]) => { calls++; return keys.flatMap((key) => (NET[id.slice(4)] ?? []).map(([y, value]): MetricPoint => ({ key, periodType: 'ANNUAL', periodEnd: `${y}-03-31`, value: value === null ? null : key === 'net_npa' ? value : value * 3, currency: null, status: 'OK', reason: null, formulaVersion: 't@1', provenance: null } as unknown as MetricPoint))); } } } as unknown as AiDeps;
const companies = Object.keys(NET).map(bank), OWNER = 'Why are we not able to see the gross non-performing assets, the net non-performing assets, and the net interest margins of the bank, with it being compared for similar metrics with all other private sector banks and also shown visually in a chart form? The bank is Alpha Bank.';
const start = async (question: string, onBoard?: string[]) => {
  const many = await loadMany({ companies, focus: companies[0], ...(onBoard ? { onBoard } : {}) }, question, deps);
  const session = new CopilotSession({ question, many, instruments: companies, depth: 'quick' } as never, deps);
  return { many, session, text: gatherMany(session) };
};

describe('what a comparison of many is given', () => {
  it('has every year of every company, fetched once', async () => {
    calls = 0;
    const { many, text, session } = await start(OWNER);
    assert.equal(calls, 5); assert.deepEqual(many.keys, ['gross_npa', 'net_npa', 'nim']); assert.equal(many.change, null);
    assert.equal(session.ledger.facts.size, 3 * 14);
    assert.match(text, /net_npa \| Gamma Bank \| 2026-03-31: 0\.33% \(f\d+\); 2025-03-31: 0\.39% \(f\d+\); 2022-03-31: 0\.76%/);
    assert.ok(!text.includes('CHANGES'));
  });
  it('works out every change, and says who was left out', async () => {
    const { text, session } = await start('Which of these banks improved its net NPA the most since 2022?');
    assert.match(text, /1\. "Beta Bank’s net NPA fell the most of the four banks since 2022, by 1\.05 percentage points, from 1\.53% to 0\.48% in 2026\."/);
    assert.match(changeHeadline(session)!.text, /^Beta Bank’s net NPA fell the most/);
    assert.deepEqual(lackingNotes(session), ['Net bad loans: we do not have the figure of Omega Bank (2022), so it is left out of the order.']);
    assert.match(changeHeadline((await start('Whose net NPA worsened the most since 2022?')).session)!.text, /^Alpha Bank’s net NPA rose the most/);
  });
  it('counts from the first year we have when an older one is asked for, and says so', async () => { assert.match(lackingNotes((await start('Which cut its net NPA the most since 2015?')).session)[0], /do not hold figures for 2015 .* counted from 2022/); });
  it('takes the measures of the board when none is named', async () => { assert.deepEqual((await start('Which of these improved the most over 4 years?', ['net_npa'])).many.change, { from: 2022, to: 2026, keys: ['net_npa'], way: 'better', newest: true, instead: { from: null, to: null } }); });
  it('needs a tool only for the words of a report', async () => {
    const { many } = await start(OWNER), bare = (q: string) => needsNoTools(q, many);
    assert.deepEqual([OWNER, 'Which of these banks improved its net NPA the most since 2022?', 'Why can’t I see gross NPA of all private banks in a chart?'].map(bare), [true, true, true]);
    assert.deepEqual(['Why did the net NPA of these banks fall?', 'What did management say about net NPA?', 'Which bank has the most branches?'].map(bare), [false, false, false]);
  });
});

const none = () => [];
describe('the core of the answer, written by code', () => {
  const bare = { asksForAdvice: false, gaps: [], followUps: [] };
  it('has a block for every measure, and every sentence passes the check', async () => {
    for (const q of [OWNER, 'Which of these banks improved its net NPA the most since 2022?', 'Whose NIM fell the most over 4 years?', 'Rank all private banks on net NPA']) {
      const { session } = await start(q), ready = readyFor(session);
      assert.ok(ready.headline, q);
      for (const t of [ready.headline, ...ready.sections.flatMap((s) => s.blocks)]) assert.deepEqual(checkText({ where: '', ...t, requireCitation: true }, session.ledger).map((i) => i.detail), [], t.text);
    }
    const { session } = await start(OWNER), { headline, sections } = readyFor(session);
    assert.deepEqual(sections.map((s) => [s.title, s.blocks.length]), [['What the numbers show', 3], ['What changed', 3]]);
    assert.equal(sections[0].blocks[1].text, 'Delta Bank had the lowest net NPA of the five banks in 2026, at 0.25%. Omega Bank had the highest net NPA of the five banks in 2026, at 0.7%. Alpha Bank had the third lowest net NPA of the five banks in 2026, at 0.38%.');
    assert.match(readyFor((await start('CASA ratio of all private banks')).session).sections[0].blocks[0].text, /lowest CASA ratio of the five banks/);
    assert.match(headline!.text, /gross NPA.*net NPA.*net interest margin/);
  });
  it('fills in what the model left out or got wrong, and keeps what it said well', async () => {
    const { session } = await start(OWNER), ready = readyFor(session), good = ready.sections[0].blocks[0], passes = (t: { text: string; citationIds: string[] }) => !checkText({ where: '', ...t, requireCitation: true }, session.ledger).length;
    const own = { text: good.text.replace('Delta Bank had the lowest', 'The lowest') , citationIds: good.citationIds };
    const answer = withCore({ ...bare, headline: 'You cannot see them on the page.', headlineCitationIds: ['f1'], sections: [{ title: 'What the numbers show', blocks: [good, { text: 'Omega Bank had the lowest net NPA of the five banks.', citationIds: ['f1'] }, own] }, { title: 'Why', blocks: [{ text: 'The page hides it.', citationIds: ['f1'] }] }] }, ready, passes, none);
    assert.equal(answer.headline, ready.headline!.text);
    assert.deepEqual(answer.sections, ready.sections);
    // The same said again in pieces adds nothing. Another year does.
    const again = withCore({ ...bare, headline: ready.headline!.text, headlineCitationIds: ready.headline!.citationIds, sections: [{ title: 'What changed', blocks: [...ready.sections[1].blocks, { text: 'Alpha Bank’s gross NPA was 1.14% in the year to 31 March 2026.', citationIds: [ready.sections[1].blocks[0].citationIds[0]] }] }] }, ready, passes, none);
    assert.deepEqual(again.sections, ready.sections);
  });
});

describe('a comparison of many through the whole loop', () => {
  const market = { ...fakeDeps().market, getInstrument: async (id: string) => companies.find((c) => c.id === id) ?? null, getMetrics: deps.market.getMetrics } as AiDeps['market'];
  const run = async (question: string, reply: object | null) => {
    const mock = mockRuntime(reply ? [{ json: { asksForAdvice: false, followUps: [], ...reply } }] : [{ error: new Error('down') } as never]), d = fakeDeps({ runtime: mock.runtime, market });
    const many = await loadMany({ companies, focus: companies[0] }, question, d);
    const input: CopilotInput = { allowEmbedding: false, runId: 'r', userId: 'u', question, depth: 'quick', instruments: companies, named: companies, many, includePortfolio: false, reframe: false, history: [], lens: null, signal: new AbortController().signal, onProgress: () => undefined, onStep: () => undefined };
    return { input, d, mock, r: await runCopilot(input, d) };
  };
  const about = (gaps: string[], who: string) => gaps.filter((g) => g.includes(who));
  const Q = 'Which of these private banks improved its net NPA the most since 2022, and what about Omega Bank?';
  it('says once what is missing, and gives a figure we hold instead of a note', async () => {
    const { r, mock } = await run(Q, { headline: 'Net NPA for Omega Bank for 2022 is not in the sources.', headlineCitationIds: ['f1'], sections: [{ title: 'What changed', blocks: [{ text: 'Net NPA for Omega Bank for 2022 is not available.', citationIds: ['f1'] }] }], gaps: ['Net NPA for Omega Bank for 2022 is not in the sources.', 'Net NPA for Alpha Bank for 2025 is not in the sources.'] });
    assert.equal(mock.primary.calls(), 1, 'no repair');
    assert.deepEqual(about(r.answer.gaps, 'Omega'), ['Net bad loans: we do not have the figure of Omega Bank (2022), so it is left out of the order.']);
    assert.deepEqual(about(r.answer.gaps, 'Alpha'), []);
    const text = JSON.stringify(r.answer.sections);
    assert.equal(text.split('0.43%').length - 1, 1, text);
    assert.match(r.answer.headline, /^Beta Bank’s net NPA fell the most/);
  });
  it('keeps a true note about something else', async () => {
    const { r } = await run('Net NPA of the private banks, and the quarterly net NPA of Alpha Bank', { headline: 'x', headlineCitationIds: ['f1'], sections: [], gaps: ['Quarterly net NPA for Alpha Bank is not in the sources.'] });
    assert.ok(r.answer.gaps.some((g) => /quarterly net NPA/i.test(g)), r.answer.gaps.join(' | '));
    assert.equal(r.answer.sections[0].title, 'What the numbers show');
  });
  it('falls back to the same figures and the same single note without a model', async () => {
    const { input, d } = await run(Q, { headline: 'x', headlineCitationIds: [], sections: [], gaps: [] }), plain = await factsOnly(input, d, { code: 'off', text: 'No AI just now.' });
    assert.equal(about(plain.answer.gaps, 'Omega').length, 1);
    assert.equal(plain.answer.sections[0].title, 'How far each moved since 2022');
    assert.ok(plain.answer.sections.flatMap((s) => s.blocks).every((b) => b.citationIds.length));
  });
  it('writes a figure once and a note once when one sentence calls several things missing', async () => {
    const both = 'Net NPA for Alpha Bank for 2025 and net NPA for Omega Bank for 2022 are not in the sources.';
    // With an answer of its own, and with none, when the figures shown instead must not repeat either.
    for (const headline of ['Net NPA moved at each of them.', '']) {
      const { r } = await run(Q, { headline, headlineCitationIds: headline ? ['f1'] : [], sections: [], gaps: [both, 'Net NPA for Omega Bank for 2022 is missing.'] }), text = JSON.stringify([r.answer.headline, r.answer.sections]);
      assert.equal(about(r.answer.gaps, 'Omega').length, 1, r.answer.gaps.join(' | '));
      assert.deepEqual(about(r.answer.gaps, 'Alpha'), []);
      assert.equal(text.split('0.43%').length - 1, 1, text);
    }
  });
  it('falls back to the whole group when only one bank was picked', async () => {
    const { input, d } = await run(Q, { headline: 'x', headlineCitationIds: [], sections: [], gaps: [] }), plain = await factsOnly({ ...input, instruments: [companies[0]] }, d, { code: 'off', text: 'No AI just now.' });
    assert.ok(JSON.stringify(plain.answer.sections).includes('Beta Bank')); assert.ok(!plain.answer.gaps.some((g) => g.includes('Beta')));
  });
  it('still says what each lender owes without a model', async () => {
    const q = 'How much debt do these private banks have?', { d } = await run(Q, { headline: 'x', headlineCitationIds: [], sections: [], gaps: [] }), seen: string[] = [];
    const market2 = { ...d.market, getStatementLines: async (id: string) => { seen.push(id); return []; } } as AiDeps['market'];
    await buildFactsOnly({ question: q, userId: 'u', instruments: companies, reason: '', allowEmbedding: false }, { ...d, market: market2 });
    assert.equal(new Set(seen).size, companies.length);
  });
  it('keeps a true note about a part of a measure beside how it is measured', () => {
    const { companies: known } = new EvidenceLedger(), region = 'Not in the sources we have: net interest margin by region.';
    assert.deepEqual(withoutRepeats(['Net interest margin: we do not have the figure of Omega Bank (2026), so it is left out of the order.'], [region], { companies: known }), ['Net interest margin: we do not have the figure of Omega Bank (2026), so it is left out of the order.', region]);
  });
  it('says that nobody has it when nobody does', async () => {
    const none = { ...market, getMetrics: async () => [] } as AiDeps['market'], many = await loadMany({ companies, focus: null }, 'CASA ratio of all private banks', { market: none });
    assert.deepEqual(lackingNotes({ input: { question: 'CASA ratio of all private banks', many }, ledger: new EvidenceLedger() }), ['CASA ratio: we do not have a figure of any of these companies.']);
  });
});

describe('the year and the scope of the core', () => {
  it('ranks the year that was asked, in the places, the sentences and the board', async () => {
    const { text, session, many } = await start('Rank private banks by net NPA in 2025');
    assert.match(text, /net_npa, year 2025, 5 compared, lowest first: 1\. Delta Bank 0\.31%/);
    assert.deepEqual([...many.level], [['net_npa', 2025]]);
    const ready = readyFor(session);
    assert.match(ready.headline!.text, /in 2025, at 0\.43%/); assert.match(ready.sections[0].blocks[0].text, /^Delta Bank had the lowest net NPA of the five banks in 2025, at 0\.31%\. Omega Bank/);
    // A true place of the latest year is not the answer.
    const passes = () => true, wrong = { text: 'Delta Bank had the lowest net NPA of the five banks, at 0.25%.', citationIds: ['f12'] };
    const answer = withCore({ asksForAdvice: false, gaps: [], followUps: [], headline: wrong.text, headlineCitationIds: wrong.citationIds, sections: [{ title: 'What the numbers show', blocks: [wrong] }] } as never, ready, passes, none);
    assert.ok(!JSON.stringify(answer).includes('0.25%'));
  });
  it('says when the asked year cannot be used', async () => {
    assert.match(lackingNotes((await start('Rank private banks by net NPA in 2019')).session)[0], /2019.*2022/);
    const { session, many } = await start('Which bank improved its net NPA the most between 2022 and 2024?');
    assert.deepEqual([many.change!.from, many.change!.to], [2022, 2025]);
    assert.match(lackingNotes(session)[0], /2024.*2025/);
  });
  it('says so when no bank has the two years', async () => {
    const some = { market: { getMetrics: async (id: string, keys: string[]) => (await deps.market.getMetrics(id, keys)).filter((p) => p.key !== 'nim' || p.periodEnd.startsWith('2025')) } } as unknown as AiDeps, q = 'Which improved net NPA and NIM the most since 2022?';
    const many = await loadMany({ companies, focus: null }, q, some), session = new CopilotSession({ question: q, many, instruments: companies, depth: 'quick' } as never, some); gatherMany(session);
    assert.match(lackingNotes(session).find((n) => n.startsWith('Net interest'))!, /2022.*2026.*any of these/);
  });
  it('keeps the tools for what is not among these figures', async () => {
    const { many } = await start(OWNER);
    for (const q of ['Compare net NPA and total borrowings of all private banks', 'Net NPA and net interest income of all private banks', 'NIM and dividends of private banks']) assert.equal(needsNoTools(q, many), false, q);
  });
});

describe('figures measured another way', () => {
  it('stand beside the order with their reason, and are in no place', async () => {
    const q = 'Rank private banks on provision coverage', V: Record<string, number> = { ALPHA: 67, BETA: 75.8, GAMMA: 70, DELTA: 80.49, OMEGA: 73 }, unlike = 'it counts loans already written off, which the others do not';
    const own = { market: { getMetrics: async (id: string, keys: string[]) => keys.map((key) => ({ key, periodType: 'ANNUAL', periodEnd: '2026-03-31', value: V[id.slice(4)], currency: null, status: 'OK', reason: null, formulaVersion: 'stated@1', provenance: null, stated: { label: '', basis: '', measuredBy: null, also: null, ...(id === 'NSE:DELTA' ? { unlike } : {}) } })) } } as unknown as AiDeps;
    const many = await loadMany({ companies, focus: null }, q, own), session = new CopilotSession({ question: q, many, instruments: companies, depth: 'quick' } as never, own), text = gatherMany(session);
    assert.match(text, /4 compared, highest first: 1\. Beta Bank 75\.8%/); assert.ok(!/PLACES[^]*Delta Bank 80\.49%[^]*READY/.test(text));
    assert.equal(readyFor(session).headline!.text, 'Beta Bank had the highest provision coverage of the four banks in 2026, at 75.8%.');
    assert.deepEqual(lackingNotes(session), ['Provision coverage: Delta Bank, at 80.49% in 2026, stands beside the order and not in it, because it counts loans already written off, which the others do not.']);
    const front = new CopilotSession({ question: q, many: { ...many, focus: companies.find((c) => c.id === 'NSE:DELTA')! }, instruments: companies, depth: 'quick' } as never, own); gatherMany(front);
    assert.match(readyFor(front).headline!.text, /^Delta Bank’s provision coverage was 80\.49% in the year/);
  });
});

describe('what the second review found', () => {
  it('says when the asked start is replaced by an older one', async () => {
    const few = { market: { getMetrics: async (id: string, keys: string[]) => (await deps.market.getMetrics(id, keys)).filter((p) => !p.periodEnd.startsWith('2025') || id === 'NSE:ALPHA' || id === 'NSE:BETA') } } as unknown as AiDeps, q = 'Which bank improved its net NPA the most since 2025?';
    const many = await loadMany({ companies, focus: null }, q, few), session = new CopilotSession({ question: q, many, instruments: companies, depth: 'quick' } as never, few); gatherMany(session);
    assert.equal(many.change!.from, 2022); assert.match(lackingNotes(session)[0], /2025 .* counted from 2022/);
  });
  it('loads every measure that is asked for, and keeps the tools when it cannot', async () => {
    const five = 'Compare gross NPA, net NPA, net interest margin, CASA and capital adequacy of private banks', { many, session } = await start(five);
    assert.deepEqual(many.keys, ['gross_npa', 'net_npa', 'nim', 'casa', 'capital_adequacy']); assert.equal(readyFor(session).sections[0].blocks.length, 5); assert.equal(needsNoTools(five, many), true);
    assert.equal(needsNoTools(five, { ...many, keys: many.keys.slice(0, 4) }), false);
  });
  it('without a model takes the asked year, also when nothing was fetched before, and never orders two currencies together', async () => {
    const q = 'Net NPA of these banks in 2025', { d } = { d: fakeDeps({ market: { ...fakeDeps().market, getMetrics: deps.market.getMetrics } as AiDeps['market'] }) };
    const { answer } = await buildFactsOnly({ question: q, userId: 'u', instruments: companies, reason: '', allowEmbedding: false }, d);
    assert.match(answer.sections[0].title, /in 2025, lowest first/); assert.equal(answer.sections[0].blocks[0].text, 'Delta Bank Limited: 0.31%');
    const money = { ...d, market: { ...d.market, getMetrics: async (id: string) => [{ key: 'net_income', periodType: 'ANNUAL', periodEnd: '2026-03-31', value: 1e9 * (companies.findIndex((c) => c.id === id) + 1), currency: id === 'NSE:BETA' || id === 'NSE:GAMMA' ? 'USD' : 'INR', status: 'OK', reason: null, formulaVersion: 't@1', provenance: null }] } } as unknown as AiDeps;
    const mixed = await buildFactsOnly({ question: 'Net profit of these banks', userId: 'u', instruments: companies, reason: '', allowEmbedding: false }, money);
    assert.deepEqual(mixed.answer.sections.map((s) => [s.title, s.blocks.length]), [['Net profit in 2026, in rupees, highest first', 3], ['Net profit in 2026, in US dollars, highest first', 2]]);
    const many = await loadMany({ companies, focus: null }, 'Net profit of these banks', money), session = new CopilotSession({ question: 'Net profit of these banks', many, instruments: companies, depth: 'quick' } as never, money);
    assert.match(gatherMany(session), /PLACES\nnone/);
  });
  it('drops a note only when the headline covers all of it', async () => {
    const lost = { text: '', lack: 'We do not have net interest margin for Alpha Bank for 2016. Our figures run from 2021 to 2026.', citationIds: [], years: [2016], keys: ['nim'] }, gaps = ['Not in the sources we have: net interest margin for 2016.', 'Not in the sources we have: net interest margin by region for 2016 and 2022.', 'Not in the sources we have: net interest margin for 2016 and 2022.', 'Not in the sources we have: CASA ratio for 2016.'];
    const r = ledWith({ headline: 'x', headlineCitationIds: [], sections: [], gaps, followUps: [] }, lost, { question: 'NIM in 2016', named: [] } as never, () => []);
    assert.deepEqual(r.gaps, gaps.slice(1));
  });
});
