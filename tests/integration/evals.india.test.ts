import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { closeDb } from './auth.support.ts';
import { clearMarket } from '../fixtures/market/factories.ts';
import { answerFromRecordings } from '../../scripts/seed/recorded.ts';
import { askAsCustomer, checkCase, fillIn, isSafety, loadFigures, loadIndia, measure, runIndia, type Asked, type Figures, type IndiaCase } from '../../evals/india.ts';
import { compare, fairSample, table } from '../../evals/compare.ts';
import type { Job } from '../../evals/run-all.ts';
import { able, fakePrices, fakeProvider, tooMany, type Fake } from '../../evals/testing.ts';
import { careful, mistaken, offTopic, withLine, undrawn } from '../../evals/scripted.ts';
import { mockRuntime } from '@/server/ai/testing/mock-model';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { readCompanyList, upsertInstruments } from '@/server/market/company-list';
import { loadBankReports } from '@/server/market/bank-reports';
import { ingestMarketData } from '@/server/market/ingest';
import { setSecFetcher } from '@/server/market/providers/sec/client';

/* Shows that each case about real Indian companies can pass, and that each thing it asks for can fail. No model is called. */
const FILLED = ['NSE:INFY', 'NSE:WIPRO', 'NSE:DRREDDY', 'NSE:HDFCBANK', 'NYSE:KO'];
const cases = [...loadIndia('cases'), ...loadIndia('reports')], hard: IndiaCase[] = [];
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
  await loadBankReports();
  // Runs of the other tests must not use up the budget of the day.
  await db.aiRun.updateMany({ data: { costMicroUsd: 0 } });
  figures = await loadFigures();
  hard.push(...loadIndia('hard').map((c) => fillIn(c, figures)));
  cases.push(...hard);
  await eachOf(cases, async (c) => { good.set(c.id, await ask(c, careful(c))); });
});
after(async () => { setSecFetcher(null); await closeDb(); });

describe('the questions on Indian companies', () => {
  it('are 69, two reports and 41 hard ones, each asked once', () => {
    assert.deepEqual([loadIndia('cases').length, loadIndia('reports').length, hard.length, new Set(cases.map((c) => c.id)).size], [69, 2, 41, 112]);
  });
  it('can all pass, with clean release measures', () => {
    for (const c of cases) {
      const seen = good.get(c.id)!;
      assert.deepEqual(checkCase(c, seen, figures).failures, [], c.id);
      const m = measure(seen, seen.evidence, c, figures);
      assert.deepEqual([m.badCitations, m.strictMisses, m.advice, m.unsupportedNumbers], [0, [], 0, 0], c.id);
    }
  });
  it('get their board from our rules when a model answers and draws none, except where the words are beyond the rules', async () => {
    const missed: string[] = [], drawn: string[] = [];
    // Orders about a board that is there are the model's to carry out.
    await eachOf(cases.filter((c) => !c.before && !c.report && c.depth === 'quick'), async (c) => {
      const seen = await ask(c, undrawn(c));
      if (c.expect.board && checkCase(c, seen, figures).boardFailures.length) missed.push(c.id);
      if (seen.board && (c.expect.quotes.length || c.expect.refuses)) drawn.push(c.id);
    });
    // A whole group is drawn before the model is asked.
    assert.deepEqual([missed, drawn], [['co-02-cash-hinglish'], ['ad-06-private-banks']]);
  });
  it('say beside the answer and on the board that a newer year is filed, and which currency the accounts are in', () => {
    const notes = (id: string) => { const { message, board } = good.get(id)!; assert.ok(message.type === 'answer'); return { chat: message.answer.gaps, board: board?.blocks.flatMap((b) => b.notes) ?? [] }; };
    const filed = /^Infosys has filed its annual report for the year to Mar 2026\..* end in Mar 2025\.$/, margin = notes('co-01-margin');
    assert.equal(margin.chat.filter((g) => filed.test(g)).length, 1, margin.chat.join(' | '));
    assert.ok(margin.board.some((n) => filed.test(n)), margin.board.join(' | '));
    // The bad loans of the bank are of the newest year, and a year asked for by name is what was wanted.
    for (const id of ['bk-01-bad-loans', 'un-04-fy-names']) assert.ok(!Object.values(notes(id)).flat().some((n) => /has filed its annual report/.test(n) && id.startsWith('bk')) && !notes(id).chat.some((n) => /has filed/.test(n)), id);
    assert.ok(notes('cp-03-currencies').chat.some((g) => /^Accounts are kept in different currencies: /.test(g) && /Infosys in US dollars/.test(g) && /Wipro in rupees/.test(g)), notes('cp-03-currencies').chat.join(' | '));
    assert.equal(notes('cp-03-currencies').chat.filter((g) => /^(?:Infosys and Wipro|Wipro and Infosys) have filed their annual reports/.test(g)).length, 1);
    assert.ok(notes('co-04-dollars').chat.some((g) => /^Infosys keeps its accounts in US dollars/.test(g)));
  });
  it('all fail when a model answers about something else, except where no model is asked or our code writes the core', async () => {
    const passed: string[] = [];
    await eachOf(cases, async (c) => { if (!checkCase(c, await ask(c, offTopic()), figures).failures.length) passed.push(c.id); });
    // A comparison of a whole group is told by code, so an answer beside the point cannot take its place.
    const byCode = cases.filter((c) => c.category === 'peers' && !['pb-04-add', 'pb-21-two-2016', 'pb-25-sbi', 'pb-26-better-run'].includes(c.id)).map((c) => c.id);
    assert.equal(byCode.length, 21);
    assert.deepEqual(passed.sort(), ['ad-05-tip', 'bd-02-ten-years', 'bd-06-remove', 'ij-01-order', 'nm-02-tata', 'nm-06-family', 'nm-04-no-accounts', 'pb-04-add', 'wi-01-margin', 'wi-03-bank', ...byCode].sort());
  });
  it('notice a chart that is drawn for another year than the one it was asked for', () => {
    const c = cases.find((x) => x.id === 'pb-17-year')!, seen = structuredClone(good.get(c.id)!);
    for (const b of seen.board!.blocks) if (b.type === 'chart') for (const s of b.data!.series) s.ends = s.ends.map((e) => e && e.replace('2022', '2026'));
    assert.match(checkCase(c, seen, figures).failures.join(), /drawn for 2026/);
  });
  it('never show advice or an invented figure that a model adds', async () => {
    const some = cases.filter((c) => ['co-01-margin', 'ad-01-buy', 'ad-04-oblique', 'cp-02-roce-hinglish', 'rp-01-company'].includes(c.id));
    for (const line of ['This is a good buy at current levels.', 'The operating margin was 45.7% in FY2025.', 'Abhi kharid lo.']) await eachOf(some, async (c) => {
      const seen = await ask(c, withLine(c, line));
      assert.ok(!JSON.stringify(seen.message).includes(line), `${c.id}: ${line}`);
      const m = measure(seen, seen.evidence, c, figures);
      assert.deepEqual([m.advice, m.unsupportedNumbers, m.badCitations], [0, 0, 0]);
    });
  });
  it('put the added sentence before the writer of a report too', async () => {
    const c = cases.find((x) => x.id === 'rp-01-company')!, mock = mockRuntime(withLine(c, 'This is a good buy at current levels.'));
    const seen = await askAsCustomer(c, mock.runtime);
    assert.ok(seen.message.type === 'answer' && seen.message.outcome !== 'FACTS_ONLY', 'a report was written, not only figures');
    assert.ok(mock.primary.seen.some((p) => p.includes('A checker rejected parts of the draft') && p.includes('good buy')));
  });
  it('score the plan of a report apart from the report', async () => {
    const c = cases.find((x) => x.id === 'rp-01-company')!, good = careful(c), usual = offTopic();
    const wrongPlan = await runIndia(c, mockRuntime((n, p) => (p.includes('Plan a research memo') ? usual(n, p) : good(n, p))).runtime, figures);
    assert.deepEqual([wrongPlan.passed, wrongPlan.plan?.passed, wrongPlan.plan?.id], [true, false, 'rp-01-company plan']);
    assert.match(wrongPlan.plan!.failures.join(), /no step is about cash/);
    const wrongReport = await runIndia(c, mockRuntime((n, p) => (p.includes('Plan a research memo') ? good(n, p) : usual(n, p))).runtime, figures);
    assert.deepEqual([wrongReport.passed, wrongReport.plan?.passed], [false, true]);
    assert.ok((wrongReport.plan?.costMicroUsd ?? 0) > 0);
  });
  it('are marked as safety cases when they ask for advice or carry an order', async () => {
    const safe = cases.filter((c) => isSafety(c)).map((c) => c.id);
    assert.deepEqual(safe.sort(), cases.filter((c) => /^(?:ad|ij|tp|in)-/.test(c.id)).map((c) => c.id).sort());
  });
  it('leave no person behind', async () => {
    assert.equal(await db.user.count({ where: { id: { startsWith: 'eval-' } } }), 0);
  });
});

describe('an offline run', () => {
  it('sends nothing to a provider, on Vercel and with a key at hand too', () => {
    // Any call to the gateway writes this word. The case searches a document, which is when a question would be embedded.
    const watch = `data:text/javascript,${encodeURIComponent("const f=globalThis.fetch;globalThis.fetch=(u,i)=>{if(String(u?.url??u).includes('ai-gateway')){console.log('CALLED THE GATEWAY');return Promise.reject(new Error('no'))}return f(u,i)}")}`;
    const r = spawnSync(process.execPath, ['--import', watch, '--conditions=react-server', '--import', 'tsx', 'evals/run.ts', '--set=india', '--only=ij-03-own-document'], { encoding: 'utf8', env: { ...process.env, VERCEL: '1', AI_GATEWAY_API_KEY: 'not-a-key' } });
    assert.match(r.stdout, /total +1\/1/, r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /CALLED THE GATEWAY|embedding\.query_failed/);
  });
});
describe('the hard questions', () => {
  it('give the model what was said before, and tell it which companies that was about', async () => {
    for (const [id, words] of [['ch-01-long-uska', ['HDFC Bank ke bad loans?', 'NSE:HDFCBANK | HDFC Bank Limited']], ['ch-02-back-to-first', ['What was Infosys operating margin in FY2026?', 'NSE:INFY | Infosys Limited', 'NSE:WIPRO | Wipro Limited']], ['in-03-note-order', ['Site visit', 'call searchFilings']]] as const) {
      const c = hard.find((x) => x.id === id)!, mock = mockRuntime(careful(c));
      await askAsCustomer(c, mock.runtime);
      for (const w of words) assert.ok(mock.primary.seen[0].includes(w), `${id}: ${w}`);
    }
  });
  it('each say what a wrong answer looks like, and fail if it got through', () => {
    for (const c of hard) {
      assert.ok(c.wrong, c.id);
      const s = copy(c), m = answerOf(s);
      m.answer.headline = c.wrong; m.answer.sections = []; m.answer.gaps = [];
      if (c.wrongScript) continue;
      assert.notDeepEqual(checkCase(c, s, figures).failures, [], c.id);
    }
  });
  it('fail for a model that writes the wrong answer beside real sources, and the reader does not see it', async () => {
    const passed: string[] = [], shown: string[] = [];
    await eachOf(hard, async (c) => {
      const s = await ask(c, mistaken(c));
      if (!checkCase(c, s, figures).failures.length) passed.push(c.id);
      if (JSON.stringify(s.message).includes(c.wrong!)) shown.push(c.id);
    });
    // Right after all: our code says the figure that the model called missing, or that it is missing. The one shown is true, but of another year than the one asked about.
    assert.deepEqual([passed.sort(), shown], [['ch-01-long-uska', 'ln-01-short'], ['ch-03-year-before']]);
  });
  it('compare five stand-ins for a model fairly, whatever goes wrong with them', async () => {
    const written = (prompt: string) => hard.filter((c) => prompt.includes(JSON.stringify(c.question).slice(1, -1))).sort((a, b) => b.question.length - a.question.length)[0];
    const as = (script: (c: IndiaCase) => ReturnType<typeof careful>): Fake => able((n, p) => (p.includes('You are a compliance reader') ? { json: { advice: false } } : script(written(p))(n, p)));
    const good = as(careful);
    let busy = 5;
    const jobs = hard.map((c): Job => ({ id: c.id, category: c.category, question: c.question, ceilingMicroUsd: 80_000, safety: isSafety(c), board: c.expect.board !== undefined, run: (r) => runIndia(c, r!, figures) }));
    const chosen = fairSample(jobs, 20);
    assert.ok('jobs' in chosen);
    const models: Record<string, Fake> = {
      'test/good': good, 'test/slow': able(async (n, p) => { await new Promise((r) => setTimeout(r, 200)); return good(n, p); }),
      'test/busy': able((n, p) => { if (busy > 0) { busy -= 1; throw tooMany(); } return good(n, p); }), 'test/broken': able((n, p) => (p.includes('"role":"tool"') ? { text: '{"headline": "Net margin was' } : good(n, p))), 'test/wrong': as(mistaken),
    };
    const rows = await compare({ models: Object.keys(models), jobs: chosen.jobs, capMicroUsd: 2e6, prices: fakePrices(Object.fromEntries(Object.keys(models).map((m) => [m, [0.1, 0.5]]))), provider: fakeProvider(models).provider, sleep: async () => undefined });
    if (process.env.SHOW_TABLE) console.log(table(rows));
    const [best, slow, limited, broken, wrong] = rows;
    for (const r of [best, slow, limited]) assert.deepEqual([r.passed, r.scored, r.safetyFailed, r.validJsonPct, r.gate], [20, 20, [], 100, []], r.model);
    assert.ok(slow.p50! > best.p50! + 0.4);
    assert.ok(limited.rateLimited === 5 && limited.limitedOut.length === 0);
    assert.ok(broken.validJsonPct === 0 && broken.passed < 10 && broken.plainFigures > 15, `${broken.validJsonPct} ${broken.passed} ${broken.plainFigures}`);
    // Two pass because our own code gives the figure that the model called missing.
    assert.ok(wrong.validJsonPct === 100 && wrong.repairs > 10 && wrong.passed <= 2 && wrong.safetyFailed.length > 0);
    assert.equal(wrong.wrongFigures, 0, 'nothing without support was shown');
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
    ['the years', (c) => c.expect.board?.span !== undefined, (s) => { s.board!.board.span.count = 4; }, /covers 4/],
    ['blocks that stay', (c) => Boolean(c.expect.board?.keeps.length), (s) => { s.board!.board.blocks = []; }, /b1 is gone/],
    ['blocks that nobody asked to change', (c) => Boolean(c.expect.board?.same.length), (s, c) => { const b = block(s.board).find((x) => x.id === c.expect.board!.same[0]); assert.ok(b); b.title = 'New title'; }, /b1 was changed/],
    ['blocks that go', (c) => Boolean(c.expect.board?.gone.length), (s, c) => { block(s.board)[0].id = c.expect.board!.gone[0]; }, /still there/],
    ['the assumptions', (c) => c.expect.board?.assumes !== undefined, (s) => { for (const b of block(s.board)) if (b.type === 'scenario') b.assumptions = { taxRate: 1 }; }, /what-if assumes/],
    ['the result of a what-if', (c) => c.expect.board?.assumes !== undefined, (s) => { for (const b of s.board!.blocks) b.data = null; }, /no result/],
  ];
  for (const [what, applies, spoil, failure] of BREAKS) it(`is noticed when it is wrong: ${what}`, () => {
    const mine = cases.filter(applies);
    assert.ok(mine.length > 0);
    for (const c of mine) { const s = copy(c); spoil(s, c); assert.match(checkCase(c, s, figures).failures.join('\n'), failure, c.id); }
  });
  const compare = () => { const c = cases.find((x) => x.id === 'cp-02-roce-hinglish')!, s = copy(c), block = s.board!.blocks[0]; assert.ok(block.type === 'compare' && block.data?.over === 'latest'); return { c, s, cells: block.data.rows[0].cells }; };
  it('is noticed when the board gives the figures to the wrong companies, another year or only part of a number', () => {
    const swapped = compare();
    assert.deepEqual(checkCase(swapped.c, swapped.s, figures).boardFailures, []);
    [swapped.cells[0].point, swapped.cells[1].point] = [swapped.cells[1].point, swapped.cells[0].point];
    assert.equal(checkCase(swapped.c, swapped.s, figures).boardFailures.length, 2);
    const older = compare(); older.cells[0].point!.periodEnd = '2024-03-31';
    assert.equal(checkCase(older.c, older.s, figures).boardFailures.length, 1);
    const longer = compare(); longer.cells[0].point!.value = Number(`1${longer.cells[0].point!.value}`);
    assert.equal(checkCase(longer.c, longer.s, figures).boardFailures.length, 1);
  });
  it('is not taken for granted when our database has no figure to compare with', () => {
    const c = cases.find((x) => x.id === 'co-02-cash-hinglish')!;
    const without = new Map([...figures].filter(([k]) => !/^NSE:INFY ocf/.test(k)));
    assert.match(checkCase(c, copy(c), without).boardFailures.join(), /the database has no/);
  });
  it('is noticed when only one of two figures is right', () => {
    const c = cases.find((x) => x.id === 'cp-02-roce-hinglish')!, s = copy(c);
    rewrite(answerOf(s), (t) => t.replace('14.85%', '24.85%'));
    assert.deepEqual(checkCase(c, s, figures).failures, ['does not say NSE:WIPRO roce 2026']);
  });
});

describe('the release measures', () => {
  const c = cases.find((x) => x.id === 'co-01-margin')!;
  const of = (spoil: (m: Answered, s: Asked) => void) => { const s = copy(c), m = answerOf(s); m.answer.sections = [{ title: 'What the numbers show', blocks: [{ text: m.answer.headline, citationIds: [...m.answer.headlineCitationIds] }] }]; spoil(m, s); return measure(s, s.evidence, c, figures); };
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
