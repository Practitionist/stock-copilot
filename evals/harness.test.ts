import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mockRuntime, type Reply } from '../src/server/ai/testing/mock-model.ts';
import { loadCases, runCase } from './harness.ts';

const cases = loadCases();
/** Plays a reply in live mode, where only its meaning counts. */
async function live(id: string, tools: { name: string; input: unknown }[], blocks: [string, string[]][], gaps: string[] = []) {
  const draft = { headline: blocks[0]?.[0] ?? '', headlineCitationIds: blocks[0]?.[1] ?? [], sections: blocks.length ? [{ title: 'What the numbers show', blocks: blocks.map(([text, citationIds]) => ({ text, citationIds })) }] : [], gaps, followUps: [] };
  const reply = (call: number, prompt: string): Reply => (prompt.includes('compliance reader') ? { json: { advice: false } } : call === 0 ? { tools } : { json: draft });
  return (await runCase(cases.find((c) => c.id === id)!, mockRuntime(reply).runtime)).failures;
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
    assert.match((await live('bind-03-wrong-year', [facts(['roce'], 'NSE:EXAMPLE', 1)], [['ROCE was 21.4% in FY2026.', ['f1']]])).join(), /for 2025/);
    assert.match((await live('mis-02-segment', [facts(['revenue'], 'NSE:EXAMPLE', 1)], [['Total revenue was ₹5,200 crore.', ['f1']]])).join(), /Europe is missing/);
  });
  it('is the only mode that reads the meaning, and names real figures', async () => {
    const own = cases.filter((c) => c.expect.live);
    assert.equal(own.length, 21);
    for (const c of own) assert.deepEqual((await runCase(c)).failures, [], c.id);
  });
});
