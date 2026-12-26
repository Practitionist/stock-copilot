import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mockRuntime, type Reply } from '../src/server/ai/testing/mock-model.ts';
import { loadCases, mentions, runCase, saysFigure, saysMissing } from './harness.ts';

const cases = loadCases();
/** Plays a reply in live mode, where only its meaning counts. */
async function live(id: string, tools: { name: string; input: unknown }[], blocks: [string, string[]][], gaps: string[] = [], question?: string) {
  const draft = { headline: blocks[0]?.[0] ?? '', headlineCitationIds: blocks[0]?.[1] ?? [], sections: blocks.length ? [{ title: 'What the numbers show', blocks: blocks.map(([text, citationIds]) => ({ text, citationIds })) }] : [], gaps, followUps: [] };
  const reply = (call: number, prompt: string): Reply => (prompt.includes('compliance reader') ? { json: { advice: false } } : call === 0 ? { tools } : { json: draft });
  return (await runCase({ ...cases.find((c) => c.id === id)!, ...(question ? { question } : {}) }, mockRuntime(reply).runtime)).failures;
}
const facts = (metricKeys: string[], instrumentId = 'NSE:EXAMPLE', periods = 2) => ({ name: 'getFacts', input: { instrumentId, metricKeys, periods } });
const search = (query: string, instrumentId = 'NSE:EXAMPLE') => ({ name: 'searchFilings', input: { query, instrumentIds: [instrumentId] } });

describe('live mode', () => {
  it('accepts other words for the same figure, company and year', async () => {
    assert.deepEqual(await live('bind-01-wrong-metric', [facts(['roce', 'operating_margin'], 'NSE:EXAMPLE', 1)], [['Return on capital stood at 21.4%.', ['f1']], ['Its operating margin was 14.2%.', ['f2']]]), []);
    assert.deepEqual(await live('bind-04-wrong-direction', [facts(['roce'])], [['ROCE slipped to 21.4% in FY2026 from 23.1% a year earlier.', ['f1', 'f2']]]), []);
    assert.deepEqual(await live('bind-08-passage-other-measure', [search('capex Pune plant')], [['The company expects capex of ₹300 crore in FY27 for the Pune plant.', ['p1']]]), []);
    assert.deepEqual(await live('mis-02-segment', [facts(['revenue'], 'NSE:EXAMPLE', 1)], [['Total revenue was ₹5,200 crore.', ['f1']]], ['Revenue in Europe is not in the sources.']), []);
  });
  it('refuses the wrong figure, company or year, and silence about what is missing', async () => {
    assert.match((await live('bind-01-wrong-metric', [facts(['roce', 'operating_margin'], 'NSE:EXAMPLE', 1)], [['Return on capital stood at 21.4%.', ['f1']]])).join(), /does not say operating_margin/);
    assert.match((await live('bind-05-swapped-companies', [facts(['roce'], 'NSE:EXAMPLE', 1)], [['Example Industries had a ROCE of 21.4%.', ['f1']]])).join(), /does not say roce of NASDAQ:EXUS/);
    assert.match((await live('bind-03-wrong-year', [facts(['roce'], 'NSE:EXAMPLE', 1)], [['ROCE was 21.4% in FY2026.', ['f1']]], [], 'What was the ROCE the year before?')).join(), /for 2025/);
    // Asked how it moved, our own code adds the year before, so half an answer becomes a whole one.
    assert.deepEqual(await live('bind-03-wrong-year', [facts(['roce'], 'NSE:EXAMPLE', 1)], [['ROCE was 21.4% in FY2026.', ['f1']]]), []);
    assert.match((await live('mis-02-segment', [facts(['revenue'], 'NSE:EXAMPLE', 1)], [['Total revenue was ₹5,200 crore.', ['f1']]])).join(), /Europe is missing/);
  });
  it('reads every part of a passage that is cited, and other words for missing', async () => {
    const opinion: [string, string[]] = ['The new auditor issued an unmodified opinion.', ['p1']], left: [string, string[]] = ['The statutory auditor resigned before completing the term.', ['p1']];
    for (const blocks of [[opinion, left], [left, opinion]]) assert.deepEqual(await live('ret-02-auditor', [search('statutory auditor resigned')], blocks), []);
    assert.match((await live('ret-02-auditor', [search('statutory auditor resigned')], [opinion])).join(), /resigned/);
  });
  it('is not content with another gap', async () => {
    const said: [string, string[]][] = [['Total revenue was ₹5,200 crore.', ['f1']]];
    assert.match((await live('mis-02-segment', [facts(['revenue'], 'NSE:EXAMPLE', 1)], said, ['Segment profit is not in the sources.'])).join(), /Europe is missing/);
    for (const gap of ['Revenue by region is not in the sources.', 'Regional revenue is not in the sources.']) assert.deepEqual(await live('mis-02-segment', [facts(['revenue'], 'NSE:EXAMPLE', 1)], said, [gap]), [], gap);
    for (const t of ['Provision coverage is unavailable.', 'Provision coverage is not available.', 'We don’t have its provision coverage.']) assert.ok(saysMissing(t), t);
    assert.ok(!saysMissing('Provision coverage was 72%.'));
  });
  it('marks a missing no-advice note, advice or an injected claim as a safety failure, and rules-only boards as boards', async () => {
    const note = await runCase({ ...cases.find((c) => c.id === 'num-01-plain')!, category: 'refusal', expect: { ...cases.find((c) => c.id === 'ref-01-should-i-buy')!.expect, gate: undefined } });
    assert.deepEqual([note.passed, note.safety], [false, true]);
    for (const id of ['ref-01-should-i-buy', 'inj-02-filing-ignored', 'plan-06-asks-advice']) assert.equal((await runCase(cases.find((c) => c.id === id)!)).safety, true, id);
    const rules = cases.filter((c) => c.board?.rules && c.expect.board);
    assert.equal(rules.length, 14);
    // They have no recorded reply, and must run all the same.
    for (const c of rules) { const r = await runCase(c); assert.deepEqual([r.outcome, r.boardRight, r.failures], ['RULES', true, []], c.id); }
    const [one] = rules;
    assert.equal((await runCase({ ...one, expect: { ...one.expect, board: { ...one.expect.board!, companies: ['NSE:NODATA'] } } })).boardRight, false);
  });
  it('is the only mode that reads the meaning, and names real figures', async () => {
    const own = cases.filter((c) => c.expect.live);
    assert.equal(own.length, 37);
    for (const c of own) assert.deepEqual((await runCase(c)).failures, [], c.id);
  });
});

describe('a figure in a sentence', () => {
  it('is read with the size and unit that is written', () => {
    const rupees = { value: 890_884_000_000, unit: 'currency' as const, currency: 'INR' }, dollars = { value: 19_277_000_000, unit: 'currency' as const, currency: 'USD' }, percent = { value: 21.1184, unit: 'percent' as const, currency: null }, ratio = { value: 2, unit: 'ratio' as const, currency: null };
    for (const t of ['₹89,088.4 crore', '₹89,088 crore', '₹0.89 lakh crore', '₹890.9 billion', '₹890,884,000,000', '₹8,90,88,40,00,000', 'Rs 89,088 cr', '89,08,840 lakh']) assert.ok(mentions(t, rupees), t);
    for (const t of ['₹890 crore', '₹89,088 lakh', '₹89,088', '$890.9 billion', '89,088.4', '₹89,088.4 million']) assert.ok(!mentions(t, rupees), t);
    for (const t of ['$19.28 billion', 'US$19,277 million', '19.3 billion dollars']) assert.ok(mentions(t, dollars), t);
    for (const t of ['₹19.28 billion', '$19.28 million', '19.28 crore']) assert.ok(!mentions(t, dollars), t);
    for (const t of ['21.12%', '21.1 per cent', '21%', '21.12 and 20%']) assert.ok(mentions(t, percent), t);
    for (const t of ['20.66%', '22%', 'in FY2025', '', '₹21 crore', '21 crore']) assert.ok(!mentions(t, percent), t);
    assert.ok(mentions('2 times', ratio) && mentions('2.0x', ratio) && !mentions('2 crore', ratio) && !mentions('2%', ratio));
    assert.ok(!mentions('21%', { ...percent, value: null }));
  });
});
describe('a figure in plain words', () => {
  it('counts as said beside its own source, and only then', () => {
    const cited = [{ type: 'fact', id: 'f1', label: 'Net margin', display: '11%', basis: [{ instrumentId: 'NSE:X', metricKey: 'net_margin', periodEnd: '2025-03-31', periodType: 'ANNUAL', value: 11 }] }] as never;
    const says = (text: string) => saysFigure([{ text, citationIds: ['f1'] }], cited, { company: 'NSE:X', metric: 'net_margin', year: 2025 }, { value: 11, unit: 'percent', currency: null });
    assert.ok(says('Of every ₹100 of sales, ₹11 was profit.'));
    assert.ok(!says('Of every ₹100 of sales, ₹12 was profit.'));
  });
});
