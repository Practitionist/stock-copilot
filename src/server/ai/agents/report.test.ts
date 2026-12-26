import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StatementLines } from '../../../contracts/index.ts';
import { fundingOf } from '../evidence/lender-debt.ts';
import { BANK, fakeDeps } from '../testing/fixtures.ts';
import { toldByCode, worthCharging, type StepResult } from './report.ts';
import { CopilotSession, type CopilotInput } from './session.ts';

const year = (y: number, deposits: number, netAdvances: number, borrowings: number): StatementLines => ({ periodType: 'ANNUAL', periodEnd: `${y}-03-31`, fiscalLabel: `FY${y}`, currency: 'INR', values: { deposits, netAdvances, borrowings, grossAdvances: null, shareholdersEquity: 1e11, totalAssets: 1e12 } as unknown as StatementLines['values'], derived: [], breaks: [], provenance: { source: 'test', sourceUrl: null, asOf: `${y}-03-31`, licence: 'TEST' } });
const lines = [year(2026, 9e11, 8e11, 1e11), year(2025, 8e11, 7e11, 1.2e11), year(2024, 7e11, 6e11, 1.4e11)];
const base = fakeDeps(), deps = { ...base, market: { ...base.market, getStatementLines: async (_id: string, o?: { limit?: number }) => lines.slice(0, o?.limit ?? 6) } };
const open = () => new CopilotSession({ question: 'Is it healthy?', instruments: [BANK], history: [], depth: 'deep' } as unknown as CopilotInput, deps);
const STEP = "Check the reported figures for loans and deposits over the years to see how the bank's main business has changed";

describe('a step about figures we hold', () => {
  it('finds the loans of a balance sheet that prints them after money set aside', async () => {
    const session = open(), rows = await fundingOf(BANK, 1, session, { loans: true });
    assert.deepEqual(rows.find((r) => r.facts[0]?.metricKeys?.[0] === 'x:loans')?.facts.map((f) => f.value), [8e11]);
  });
  it('is told by code when nothing the model wrote passed', async () => {
    const told = await toldByCode(STEP, [], [], open());
    assert.deepEqual(told.map((t) => t.text), ['Example Bank’s loans were ₹80,000 crore in the year to 31 March 2026, against ₹70,000 crore in the year to 31 March 2025.', 'Example Bank’s deposits were ₹90,000 crore in the year to 31 March 2026, against ₹80,000 crore in the year to 31 March 2025.']);
  });
  it('gets back only the measures of its refused sentences when others passed', async () => {
    const session = open(), rows = await fundingOf(BANK, 3, session), id = (what: string, i: number) => rows.find((r) => r.what === what)!.facts[i]!.id;
    const kept = [{ text: 'Deposits were ₹90,000 crore in the year to 31 March 2026.', citationIds: [id('Deposits', 0)] }];
    const told = await toldByCode(STEP, [{ text: 'Borrowings are still higher than before.', citationIds: [id('Borrowings', 0), id('Borrowings', 2), id('Deposits', 0)] }], kept, session);
    assert.deepEqual(told.map((t) => t.text), ['Example Bank’s borrowings were ₹10,000 crore in the year to 31 March 2026, against ₹12,000 crore in the year to 31 March 2025.']);
  });
  it('uses the ratios its words name, and does not take bad loans for loans', async () => {
    const told = await toldByCode('Look at the bad loans before and after money set aside', [], [], open());
    assert.ok(told.length > 0 && told.every((t) => !/Bank’s loans/.test(t.text)), told.map((t) => t.text).join(' | '));
    assert.deepEqual(await toldByCode('Read what the auditor says', [], [], open()), []);
  });
});

const good: StepResult = { step: 's', findings: [{ text: 'f', citationIds: ['f1'] }], why: null }, ours: StepResult = { step: 's', findings: [], why: 'the research for it did not finish' }, theirs: StepResult = { ...ours, why: 'it found nothing in our sources', theirs: true };
it('a report counts by the steps that could be expected of us', () => {
  assert.equal(worthCharging(2, [good, good, theirs, theirs, theirs, theirs]), true, 'padded with steps that lead nowhere');
  assert.equal(worthCharging(1, [good, theirs]), true);
  assert.equal(worthCharging(1, [good, ours]), true);
  assert.equal(worthCharging(1, [good, ours, ours]), false, 'our side failed most of it');
  assert.equal(worthCharging(1, [good, ours, ours, theirs]), false);
  assert.equal(worthCharging(0, [theirs]), false, 'nothing was found');
});
