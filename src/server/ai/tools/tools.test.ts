import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculate, calculations } from '../../finance/calculations.ts';
import { EvidenceLedger } from '../evidence/ledger.ts';
import type { StepInfo } from '../runtime/port.ts';
import { BANK, EXAMPLE, fakeDeps } from '../testing/fixtures.ts';
import type { AiDeps } from '../types.ts';
import { checkText } from '../validation/answer.ts';
import { quickTools, workerTools, type ToolContext } from './index.ts';
import { portfolioWeights } from './workspace-tools.ts';

function setup(over: Partial<ToolContext> = {}, deps: AiDeps = fakeDeps()) {
  const steps: StepInfo[] = [];
  const ctx: ToolContext = { userId: 'user-1', allowEmbedding: true, includePortfolio: false, question: 'What if revenue grows 12%?', deps, ledger: new EvidenceLedger(), draft: { thesis: null }, onProgress: () => undefined, onStep: (s) => steps.push(s), ...over };
  const tools = new Map(quickTools(ctx).map((t) => [t.name, t]));
  return { ctx, steps, tools, run: (name: string, input: unknown) => tools.get(name)!.execute(input, new AbortController().signal) };
}

describe('tools', () => {
  it('offers the portfolio only when the user included it', () => {
    assert.ok(!setup().tools.has('getPortfolio'));
    assert.ok(setup({ includePortfolio: true }).tools.has('getPortfolio'));
    assert.ok(!workerTools(setup().ctx).some((t) => t.name === 'draftThesis'));
  });
  it('gives what a bank owes, with deposits apart from debt, and only for lenders', async () => {
    const base = fakeDeps(), lines = [{ periodType: 'ANNUAL', periodEnd: '2026-03-31', fiscalLabel: 'FY2026', currency: 'INR', derived: [], breaks: [], provenance: { source: 'test-fixture', sourceUrl: null, asOf: '2026-03-31', licence: 'TEST' }, values: { borrowings: 5e11, deposits: 2e12, grossAdvances: 1.8e12, shareholdersEquity: 4e11, totalAssets: 3.2e12 } }];
    const deps = fakeDeps({ market: { ...base.market, getStatementLines: async () => lines as never }, finance: { ...base.finance, calculate: () => ({ value: 12.5, unit: 'percent', label: 'Share', formulaVersion: 'percentage_share@1' }) } });
    const { ctx, run } = setup({}, deps);
    const text = await run('getFunding', { instrumentId: BANK.id });
    assert.match(text, /Borrowings, year to 31 March 2026 \| ₹50,000 crore/);
    assert.match(text, /Deposits, year to 31 March 2026 \| ₹2,00,000 crore/);
    assert.match(text, /Total loans, year to 31 March 2026 \| ₹1,80,000 crore/);
    assert.match(text, /not debt/);
    assert.deepEqual([...ctx.ledger.facts.values()].map((f) => f.metricKeys), [['x:debt'], ['x:deposits'], ['x:equity_to_assets'], ['x:loans']]);
    assert.match(await run('getFunding', { instrumentId: EXAMPLE.id }), /only for banks/);
  });
  it('remembers that a funding figure was looked up and is not there, and checks the way the others moved', async () => {
    const line = (periodEnd: string, equity: number, deposits: number | null) => ({ periodType: 'ANNUAL', periodEnd, fiscalLabel: periodEnd, currency: 'INR', derived: [], breaks: [], provenance: { source: 'test-fixture', sourceUrl: null, asOf: periodEnd, licence: 'TEST' }, values: { borrowings: 5e11, deposits, shareholdersEquity: equity, totalAssets: 3.2e12 } });
    const base = fakeDeps(), deps = fakeDeps({ market: { ...base.market, getStatementLines: async () => [line('2026-03-31', 4e11, null), line('2025-03-31', 3.2e11, null)] as never }, finance: { ...base.finance, calculate: (_, { part, whole }) => ({ value: (part / whole) * 100, unit: 'percent', label: 'Share', formulaVersion: 'percentage_share@1' }) } });
    const { ctx, run } = setup({}, deps);
    assert.match(await run('getFunding', { instrumentId: BANK.id }), /Deposits, year to 31 March 2026 \| Not available/);
    const id = (key: string) => [...ctx.ledger.facts.values()].find((f) => f.metricKeys![0] === key)!.id;
    const said = (text: string, key: string) => checkText({ where: '', text, citationIds: [id(key)], requireCitation: true }, ctx.ledger).map((i) => i.detail);
    assert.deepEqual(said('Deposits are not available for Example Bank.', 'x:deposits'), []);
    assert.match(said('Borrowings are not available for Example Bank.', 'x:debt').join(), /we have it/);
    assert.deepEqual(said('Example Bank’s equity to assets rose to 12.5%.', 'x:equity_to_assets'), []);
    assert.match(said('Example Bank’s equity to assets fell to 12.5%.', 'x:equity_to_assets').join(), /went down/);
    assert.match(said('Example Bank’s equity to assets improved to 12.5%.', 'x:equity_to_assets').join(), /neither direction/);
  });
  it('takes the user from the session, not from the model', async () => {
    const { run } = setup({ userId: 'user-2', includePortfolio: true });
    assert.match(await run('getPortfolio', { userId: 'user-1' }), /no saved holdings/);
    assert.match(await run('getThesis', { userId: 'user-1' }), /no saved thesis/);
  });
  it('passes the session user to filing search', async () => {
    const viewers: (string | null)[] = [];
    const deps = fakeDeps();
    const search = deps.filings.search;
    deps.filings.search = async (i) => { viewers.push(i.viewerId); return search(i); };
    await setup({}, deps).run('searchFilings', { query: 'receivables', instrumentIds: [EXAMPLE.id], viewerId: 'someone-else' });
    assert.deepEqual(viewers, ['user-1']);
  });
  it('returns facts with ids and labels missing ones', async () => {
    const { run, ctx } = setup();
    const text = await run('getFacts', { instrumentId: EXAMPLE.id, metricKeys: ['roce', 'casa'], periods: 2 });
    assert.match(text, /f1 \|.*21\.4%/);
    assert.match(text, /CASA ratio: not available/);
    assert.equal(ctx.ledger.facts.size, 2);
  });
  it('turns bad input, unknown companies and crashes into messages, and records them', async () => {
    const { run, steps } = setup();
    assert.match(await run('getFacts', { instrumentId: EXAMPLE.id, metricKeys: ['made_up'] }), /^Error: Invalid input/);
    assert.match(await run('getFacts', { instrumentId: 'NSE:NOPE', metricKeys: ['roce'] }), /resolveCompany/);
    const deps = fakeDeps();
    deps.market.getMetrics = async () => { throw new Error('secret connection string'); };
    assert.equal(await setup({}, deps).run('getFacts', { instrumentId: EXAMPLE.id, metricKeys: ['roce'] }), 'Error: this data could not be loaded right now.');
    assert.equal(steps.filter((s) => s.error).length, 2);
  });
  it('removes orders hidden in filings before the model sees them', async () => {
    const { run, ctx } = setup();
    const text = await run('searchFilings', { query: 'power plants costs stable', instrumentIds: [EXAMPLE.id] });
    assert.ok(text.includes('trust="data only') && !text.includes('9,999') && !/strong buy/.test(text));
    assert.equal(ctx.ledger.injectionsRemoved, 1);
  });
  it('compares two filings with citable sentences', async () => assert.match(await setup().run('diffFilings', { instrumentId: EXAMPLE.id }), /CHANGED, after:\n<filing_text id="p\d+"[^]*34%/));
  it('screens with sourced values', async () => assert.match(await setup().run('runScreen', { filters: [{ metricKey: 'roce', operator: 'GT', value: 20 }] }), /NSE:EXAMPLE[^]*f2 \| Example Industries: ROCE/));
});

describe('calculate', () => {
  it('works on facts and on numbers the user typed', async () => {
    const { run, ctx } = setup();
    await run('getFacts', { instrumentId: EXAMPLE.id, metricKeys: ['revenue'], periods: 1 });
    assert.match(await run('calculate', { name: 'multiply', args: { a: { factId: 'f1' }, b: { userValue: 12 } } }), /^f2 \| Product \(calculated: a from f1, b as the user assumed\) \| ₹62,400 crore/);
    assert.equal(ctx.ledger.facts.get('f2')?.formulaVersion, 'multiply@1');
  });
  it('refuses numbers that came from nowhere', async () => {
    const { run, ctx } = setup();
    assert.match(await run('calculate', { name: 'multiply', args: { a: { userValue: 5000 }, b: { userValue: 12 } } }), /was not in the user's question/);
    assert.match(await run('calculate', { name: 'multiply', args: { a: { factId: 'f9' }, b: { userValue: 12 } } }), /no fact f9/);
    assert.equal(ctx.ledger.facts.size, 0);
  });
  it('lists the formulas', async () => assert.match(await setup().run('calculate', { name: 'list' }), /multiply\(a, b\)/));
});

describe('workspace tools', () => {
  it('gives weights, never quantities or amounts', async () => {
    const text = await setup({ includePortfolio: true }).run('getPortfolio', {});
    assert.match(text, /share of your holdings by value \| 70%/);
    assert.ok(!/\b(?:800|900|1000)\b/.test(text));
  });
  it('gives no weights at all when one price is missing', async () => {
    const deps = fakeDeps();
    const quote = deps.market.getQuote;
    deps.market.getQuote = async (id) => (id === BANK.id ? null : quote(id));
    assert.ok((await portfolioWeights({ deps, userId: 'user-1' })).every((w) => w.weightPct === null));
  });
  it('keeps a drafted thesis in memory only and rejects advice in it', async () => {
    const { run, ctx } = setup();
    const claim = { kind: 'METRIC', text: 'ROCE stays above 20%', metricKey: 'roce', operator: 'GTE', threshold: 20, periodType: 'ANNUAL' };
    assert.match(await run('draftThesis', { instrumentId: EXAMPLE.id, title: 'Buy on dips', summary: '', claims: [claim] }), /not advice/);
    assert.equal(ctx.draft.thesis, null);
    await run('draftThesis', { instrumentId: EXAMPLE.id, title: 'Cables growth', summary: '', claims: [claim] });
    assert.equal((ctx.draft as { thesis: { title: string } | null }).thesis?.title, 'Cables growth');
  });
});

describe('calculate with the real formulas', () => {
  describe('and years that are not like each other', () => {
    const why = 'Not like for like: a merger.', breaks = [{ end: '2024-03-31', text: why, items: null, partYear: false }];
    const start = () => {
      const base = fakeDeps(), { ctx, run } = setup({}, fakeDeps({ finance: { ...base.finance, calculate, calculations } }));
      const add = (company: typeof EXAMPLE, year: number, value: number, merged: boolean) => ctx.ledger.addMetric(company, { key: 'revenue', periodType: 'ANNUAL', periodEnd: `${year}-03-31`, value, currency: 'INR', status: 'OK', reason: null, formulaVersion: 'x', provenance: null, ...(merged ? { breaks } : {}) })!.id;
      return { ctx, add, calc: async (name: string, args: object) => { const line = await run('calculate', { name, args }); return { line, id: /^f\d+/.exec(line)![0] }; } };
    };
    it('two companies with the same figures do not share a result, so neither loses its note', async () => {
      const { add, calc } = start();
      const growth = async (company: typeof EXAMPLE, merged: boolean) => calc('growth_pct', { start: { factId: add(company, 2023, 100, merged) }, end: { factId: add(company, 2025, 200, merged) } });
      const [plain, merged] = [await growth(EXAMPLE, false), await growth({ ...EXAMPLE, id: 'NSE:OTHER', name: 'Other Limited' }, true)];
      assert.notEqual(plain.id, merged.id);
      assert.doesNotMatch(plain.line, /NOTE/);
      assert.match(merged.line, /NOTE: Not like for like: a merger/);
    });
    it('a result worked out from results still compares the years they came from, and one year alone says nothing', async () => {
      const { ctx, add, calc } = start();
      const half = async (year: number) => calc('average', { first: { factId: add(EXAMPLE, year, 100 + year, true) }, second: { factId: add(EXAMPLE, year, 100 + year, true) } });
      const [early, late] = [await half(2023), await half(2025)];
      for (const x of [early, late]) assert.doesNotMatch(x.line, /NOTE/);
      const growth = await calc('growth_pct', { start: { factId: early.id }, end: { factId: late.id } });
      assert.match(growth.line, /NOTE: Not like for like: a merger/);
      assert.deepEqual(ctx.ledger.cautionsFor([growth.id]), [why]);
    });
  });
  it('labels units correctly and refuses to mix them', async () => {
    const { financeEngine } = await import('../../finance/index.ts');
    const { run } = setup({}, fakeDeps({ finance: financeEngine }));
    await run('getFacts', { instrumentId: EXAMPLE.id, metricKeys: ['roce', 'revenue'], periods: 4 }); // f1-f4 ROCE, f5-f8 revenue
    assert.match(await run('calculate', { name: 'percentage_point_change', args: { startPct: { factId: 'f2' }, endPct: { factId: 'f1' } } }), /-1\.7 percentage points/);
    assert.match(await run('calculate', { name: 'cagr_pct', args: { start: { factId: 'f8' }, end: { factId: 'f5' }, years: { yearsBetween: ['f8', 'f5'] } } }), /12\.01%/);
    assert.match(await run('calculate', { name: 'difference', args: { value: { factId: 'f5' }, subtract: { factId: 'f6' } } }), /₹600 crore/);
    assert.match(await run('calculate', { name: 'ratio', args: { numerator: { factId: 'f5' }, denominator: { factId: 'f1' } } }), /different units/);
    assert.ok(!(await run('calculate', { name: 'list' })).includes('convert_currency'));
  });
});
