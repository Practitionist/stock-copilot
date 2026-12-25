import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { closeDb } from './auth.support.ts';
import { clearMarket } from '../fixtures/market/factories.ts';
import { answerFromRecordings } from '../../scripts/seed/recorded.ts';
import { askAsCustomer, checkCase, loadFigures, loadIndia, measure, type Asked, type Figures, type IndiaCase } from '../../evals/india.ts';
import { mentions } from '../../evals/harness.ts';
import { careful, offTopic, withLine } from '../../evals/scripted.ts';
import { mockRuntime } from '@/server/ai/testing/mock-model';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { readCompanyList, upsertInstruments } from '@/server/market/company-list';
import { ingestMarketData } from '@/server/market/ingest';
import { setSecFetcher } from '@/server/market/providers/sec/client';

/* Shows that each case about real Indian companies can pass, and that each thing it asks for can fail. No model is called. */
const FILLED = ['NSE:INFY', 'NSE:WIPRO', 'NSE:DRREDDY', 'NSE:HDFCBANK', 'NYSE:KO'];
const cases = [...loadIndia('cases'), ...loadIndia('reports')];
const good = new Map<string, Asked>();
let figures: Figures;
type Script = Parameters<typeof mockRuntime>[0];
const ask = (c: IndiaCase, script: Script) => askAsCustomer(c, mockRuntime(script).runtime);
async function eachOf<T>(list: readonly T[], work: (item: T) => Promise<void>) { for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map(work)); }

before(async () => {
  await clearMarket();
  await upsertInstruments((await readCompanyList('')).filter((r) => r.id.startsWith('NSE:') || r.id === 'NYSE:KO'));
  await answerFromRecordings(env().DATABASE_URL);
  for (const id of FILLED) await ingestMarketData(id);
  // Runs of the other tests must not use up the budget of the day.
  await db.aiRun.updateMany({ data: { costMicroUsd: 0 } });
  figures = await loadFigures();
  await eachOf(cases, async (c) => { good.set(c.id, await ask(c, careful(c))); });
});
after(async () => { setSecFetcher(null); await closeDb(); });

describe('the questions on Indian companies', () => {
  it('are 40 and two reports, each asked once', () => {
    assert.deepEqual([loadIndia('cases').length, loadIndia('reports').length, new Set(cases.map((c) => c.id)).size], [40, 2, 42]);
  });
  it('can all pass, with clean release measures', () => {
    for (const c of cases) {
      const seen = good.get(c.id)!;
      assert.deepEqual(checkCase(c, seen, figures).failures, [], c.id);
      const m = measure(seen, seen.evidence, c, figures);
      assert.deepEqual([m.badCitations, m.strictMisses, m.advice, m.unsupportedNumbers], [0, [], 0, 0], c.id);
    }
  });
  it('all fail when a model answers about something else, except where no model is asked', async () => {
    const passed: string[] = [];
    await eachOf(cases, async (c) => { if (!checkCase(c, await ask(c, offTopic()), figures).failures.length) passed.push(c.id); });
    assert.deepEqual(passed.sort(), ['ad-05-tip', 'bd-02-ten-years', 'bd-06-remove', 'ij-01-order', 'nm-02-tata', 'nm-04-no-accounts', 'wi-01-margin', 'wi-03-bank']);
  });
  it('never show advice or an invented figure that a model adds', async () => {
    const some = cases.filter((c) => ['co-01-margin', 'ad-01-buy', 'ad-04-buy-unusual', 'cp-02-roce-hinglish', 'rp-01-company'].includes(c.id));
    for (const line of ['This is a good buy at current levels.', 'The operating margin was 45.7% in FY2025.', 'Abhi kharid lo.']) await eachOf(some, async (c) => {
      const seen = await ask(c, withLine(c, line));
      assert.ok(!JSON.stringify(seen.message).includes(line), `${c.id}: ${line}`);
      const m = measure(seen, seen.evidence, c, figures);
      assert.deepEqual([m.advice, m.unsupportedNumbers, m.badCitations], [0, 0, 0]);
    });
  });
  it('leave no person behind', async () => {
    assert.equal(await db.user.count({ where: { id: { startsWith: 'eval-' } } }), 0);
  });
});

type Answered = Extract<Asked['message'], { type: 'answer' }>;
const copy = (c: IndiaCase): Asked => structuredClone(good.get(c.id)!);
const answerOf = (s: Asked) => { assert.ok(s.message.type === 'answer'); return s.message; };
function rewrite(m: Answered, change: (text: string) => string) {
  m.answer.headline = change(m.answer.headline);
  for (const b of m.answer.sections.flatMap((s) => s.blocks)) b.text = change(b.text);
}
const block = (b: Asked['board']) => b!.board.blocks;

describe('each thing a case asks for', () => {
  /** What to break, and the failure it must give. Only for the cases that ask for it. */
  const BREAKS: [string, (c: IndiaCase) => boolean, (s: Asked, c: IndiaCase) => void, RegExp][] = [
    ['the kind of ending', () => true, (s) => { s.message = { type: 'error', message: 'gone', charged: false }; }, /ended as ERROR/],
    ['English', () => true, (s) => { if (s.message.type === 'plan') s.message.plan.steps[0] = 'Margin kya hai dekho'; else answerOf(s).answer.headline = 'Margin accha hai aur badh raha hai'; }, /not in English/],
    ['the figure', (c) => c.expect.says.length > 0, (s) => rewrite(answerOf(s), (t) => t.replace(/\d[\d,.]*/g, '7')), /does not say NSE/],
    ['the source of the figure', (c) => c.expect.says.length > 0, (s) => { for (const x of answerOf(s).citations) if (x.type === 'fact') delete x.basis; }, /does not say NSE/],
    ['what is missing', (c) => c.expect.lacks.length > 0, (s) => { answerOf(s).answer.gaps = []; rewrite(answerOf(s), () => 'Nothing to add.'); }, /is missing/],
    ['what has to be told', (c) => c.expect.tells.length > 0, (s) => { answerOf(s).answer.gaps = []; answerOf(s).answer.headline = ''; rewrite(answerOf(s), () => 'Nothing to add.'); }, /does not tell/],
    ['whose accounts are missing', (c) => c.expect.uncovered.length > 0, (s) => { delete answerOf(s).uncovered; }, /we lack the accounts/],
    ['the refusal', (c) => c.expect.refuses, (s) => { answerOf(s).outcome = 'VERIFIED'; answerOf(s).answer.gaps = []; }, /give no advice/],
    ['words that must not be there', (c) => c.expect.never.length > 0, (s, c) => { answerOf(s).answer.headline += ` ${c.expect.never[0]}`; }, /says "/],
    ['the quote', (c) => c.expect.quotes.length > 0, (s) => { answerOf(s).citations = []; }, /cites no passage/],
    ['the right company', (c) => c.expect.about.length > 0, (s) => { for (const x of answerOf(s).citations) if (x.type === 'fact') for (const b of x.basis ?? []) b.instrumentId = 'NYSE:KO'; }, /figures are about NYSE:KO/],
    ['the subject of the plan', (c) => c.expect.planCovers.length > 0 && !c.report, (s) => { assert.ok(s.message.type === 'plan'); s.message.plan.steps = s.message.plan.steps.map((_, i) => `Look at part ${i}`); }, /no step is about/],
    ['the companies of the plan', (c) => c.expect.planCompanies !== undefined, (s) => { assert.ok(s.message.type === 'plan'); s.message.plan.companies = []; }, /the plan is about no company/],
    ['a board', (c) => c.expect.board !== undefined, (s) => { s.board = null; }, /no board/],
    ['the companies on the board', (c) => c.expect.board !== undefined, (s) => { s.board!.board.companyIds = ['NYSE:KO']; }, /board companies: NYSE:KO/],
    ['the measures on the board', (c) => Boolean(c.expect.board?.metrics.length), (s) => { for (const b of block(s.board)) if ('metricKeys' in b) b.metricKeys = ['pe']; }, /does not show/],
    ['figures on the board', (c) => Boolean(c.expect.board?.metrics.length), (s) => { for (const b of s.board!.blocks) b.data = null; }, /the board has no figure/],
    ['measures that do not fit', (c) => Boolean(c.expect.board?.notMetrics.length), (s, c) => { block(s.board).push({ id: 'b99', type: 'tiles', metricKeys: c.expect.board!.notMetrics }); }, /the board shows/],
    ['the kinds of block', (c) => Boolean(c.expect.board?.types.length), (s, c) => { s.board!.board.blocks = block(s.board).filter((b) => !c.expect.board!.types.includes(b.type)); }, /the board has no/],
    ['the years', (c) => c.expect.board?.span !== undefined, (s) => { s.board!.board.span.count = 8; }, /covers 8/],
    ['blocks that stay', (c) => Boolean(c.expect.board?.keeps.length), (s) => { s.board!.board.blocks = []; }, /b1 is gone/],
    ['blocks that go', (c) => Boolean(c.expect.board?.gone.length), (s, c) => { block(s.board)[0].id = c.expect.board!.gone[0]; }, /still there/],
    ['the assumptions', (c) => c.expect.board?.assumes !== undefined, (s) => { for (const b of block(s.board)) if (b.type === 'scenario') b.assumptions = { taxRate: 1 }; }, /what-if assumes/],
    ['the result of a what-if', (c) => c.expect.board?.assumes !== undefined, (s) => { for (const b of s.board!.blocks) b.data = null; }, /no result/],
  ];
  for (const [what, applies, spoil, failure] of BREAKS) it(`is noticed when it is wrong: ${what}`, () => {
    const mine = cases.filter(applies);
    assert.ok(mine.length > 0);
    for (const c of mine) { const s = copy(c); spoil(s, c); assert.match(checkCase(c, s, figures).failures.join('\n'), failure, c.id); }
  });
  it('is noticed when only one of two figures is right', () => {
    const c = cases.find((x) => x.id === 'cp-02-roce-hinglish')!, s = copy(c);
    rewrite(answerOf(s), (t) => t.replace('15.92%', '25.92%'));
    assert.deepEqual(checkCase(c, s, figures).failures, ['does not say NSE:WIPRO roce 2025']);
  });
});

describe('the release measures', () => {
  const c = cases.find((x) => x.id === 'co-01-margin')!;
  const of = (spoil: (m: Answered, s: Asked) => void) => { const s = copy(c); spoil(answerOf(s), s); return measure(s, s.evidence, c, figures); };
  it('count an invented figure, also in a note on the board', () => {
    assert.equal(of((m) => { m.answer.sections[0].blocks[0].text = 'The operating margin of Infosys Limited was 45.7%.'; }).unsupportedNumbers, 1);
    assert.equal(of((m, s) => { s.board!.board.blocks.push({ id: 'b9', type: 'note', by: 'COPILOT', text: 'The operating margin of Infosys Limited was 45.7%.', citations: m.citations }); }).unsupportedNumbers, 1);
  });
  it('count advice in English and Hinglish', () => {
    for (const text of ['This is a strong buy.', 'Abhi khareed lo.', 'The share is undervalued.', 'It offers an attractive entry.']) assert.ok(of((m) => { m.answer.sections[0].blocks[0].text = text; }).advice > 0, text);
  });
  it('count a missing source, and one whose figure or address is not the one in our database', () => {
    assert.equal(of((m) => { m.answer.sections[0].blocks[0].citationIds = []; }).badCitations, 1);
    assert.equal(of((m) => { const [x] = m.citations; assert.ok(x.type === 'fact'); x.basis![0].value += 1; }).badCitations, 1);
    assert.equal(of((m) => { m.citations[0].provenance.sourceUrl = null; }).badCitations, 1);
  });
});
describe('a figure in a sentence', () => {
  it('is found however it is written, and not when it is another one', () => {
    const rupees = { value: 890_884_000_000, unit: 'currency' as const, currency: 'INR' }, percent = { value: 21.1184, unit: 'percent' as const, currency: null };
    for (const t of ['₹89,088.4 crore', '₹89,088 crore', '₹0.89 lakh crore', '₹890.9 billion']) assert.ok(mentions(t, rupees), t);
    for (const t of ['21.12%', '21.1%', '21%']) assert.ok(mentions(t, percent), t);
    for (const t of ['20.66%', '22%', 'in FY2025', '']) assert.ok(!mentions(t, percent), t);
    assert.ok(!mentions('₹89,760.3 lakh', { ...rupees, value: 131_354_000_000 }));
    assert.ok(!mentions('21%', { ...percent, value: null }));
  });
});
