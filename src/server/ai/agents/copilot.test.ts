import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Answer } from '../../../contracts/copilot.ts';
import { APICallError } from 'ai';
import { NO_ADVICE_NOTE, REFRAME_NOTE } from '../policy/notes.ts';
import { BANK, EXAMPLE, fakeDeps, NBFC, US } from '../testing/fixtures.ts';
import { mockRuntime, type Reply } from '../testing/mock-model.ts';
import { runCopilot, runPlanner } from './copilot.ts';
import type { CopilotInput } from './session.ts';
import type { StepInfo } from '../runtime/port.ts';
import type { MetricPoint } from '../../../contracts/index.ts';

const getRoce: Reply = { tools: [{ name: 'getFacts', input: { instrumentId: EXAMPLE.id, metricKeys: ['roce'], periods: 2 } }] };
const answer = (blocks: Answer['sections'][0]['blocks'], over: Partial<Answer> = {}): Answer => ({ headline: 'ROCE was 21.4% in the latest year.', headlineCitationIds: ['f1'], sections: [{ title: 'Returns', blocks }], gaps: [], followUps: [], ...over });
const good = { text: 'ROCE was 21.4%, against 23.1% a year earlier.', citationIds: ['f1', 'f2'] };
const bad = { text: 'ROCE will reach 30%.', citationIds: ['f1'] };

const plainInput = (question: string): CopilotInput => ({ allowEmbedding: false, runId: 'r', userId: 'u', question, depth: 'quick', instruments: [EXAMPLE], includePortfolio: false, reframe: false, history: [], lens: null, signal: new AbortController().signal, onProgress: () => undefined, onStep: () => undefined });
function start(replies: Parameters<typeof mockRuntime>[0], over: Partial<CopilotInput> = {}, options: Parameters<typeof mockRuntime>[1] = {}) {
  const mock = mockRuntime(replies, options);
  const stages: string[] = [];
  const input: CopilotInput = {
    allowEmbedding: true, runId: 'run-1', userId: 'user-1', question: 'Why did ROCE fall?', depth: 'quick', instruments: [EXAMPLE], includePortfolio: false, reframe: false, history: [], lens: null,
    signal: new AbortController().signal, onProgress: (s) => stages.push(s), onStep: () => undefined, ...over,
  };
  return { mock, stages, result: runCopilot(input, fakeDeps({ runtime: mock.runtime })) };
}

describe('quick answers', () => {
  it('returns a verified answer with citations that carry their source', async () => {
    const { result, mock } = start([getRoce, { json: answer([good]) }]);
    const r = await result;
    assert.equal(r.outcome, 'VERIFIED');
    assert.equal(r.chargeable, true);
    assert.deepEqual(r.citations.map((c) => c.id).sort(), ['f1', 'f2']);
    assert.equal(r.modelId, 'anthropic/claude-haiku-5.5');
    assert.equal(r.usage.inputTokens, 2000);
    assert.equal(r.usage.costMicroUsd, 400); // 2 × (1000 × 0.1 + 200 × 0.5)
    assert.ok(r.prompts.some((p) => p.id === 'system'));
    assert.equal(mock.primary.calls(), 2);
  });
  it('repairs once', async () => {
    const { result, stages, mock } = start([getRoce, { json: answer([good, bad]) }, { json: answer([good]) }]);
    const r = await result;
    assert.equal(r.outcome, 'VERIFIED');
    assert.equal(r.validation.repaired, true);
    assert.deepEqual(stages.slice(-2), ['checking', 'repairing']);
    assert.match(mock.primary.seen[2], /REJECTED/);
  });
  it('removes what still fails, says so, and never shows the invented number', async () => {
    const { result, mock } = start([getRoce, { json: answer([good, bad]) }, { json: answer([good, bad]) }]);
    const r = await result;
    assert.equal(r.outcome, 'TRIMMED');
    assert.equal(r.chargeable, true);
    assert.ok(r.answer.gaps.some((g) => /removed/.test(g)));
    assert.ok(!JSON.stringify([r.answer, r.citations]).includes('30%'));
    assert.equal(mock.primary.calls(), 3);
  });
  it('does not charge when most of the answer was removed', async () => {
    const r = await start([getRoce, { json: answer([good, bad, bad, bad]) }, { json: answer([good, bad, bad, bad]) }]).result;
    assert.equal(r.outcome, 'TRIMMED');
    assert.equal(r.chargeable, false);
  });
  it('tells the step to the newest year when the model tells an older one, or looked up one year only', async () => {
    const keys = ['revenue', 'net_income', 'roce'], ask = { question: 'Example revenue, net profit and ROCE' }, all: Reply = { tools: [{ name: 'getFacts', input: { instrumentId: EXAMPLE.id, metricKeys: keys, periods: 3 } }] };
    // Three years of each: f1 to f3 revenue, f4 to f6 net profit, f7 to f9 ROCE.
    const headline = 'Example’s revenue was ₹5,200 crore, its net profit was ₹510 crore and its ROCE was 21.4% in the year to 31 March 2026.', older = [{ text: 'Revenue was ₹4,600 crore in the year to 31 March 2025, against ₹4,100 crore in the year to 31 March 2024.', citationIds: ['f2', 'f3'] }, { text: 'ROCE was 23.1% in the year to 31 March 2025, against 24.6% in the year to 31 March 2024.', citationIds: ['f8', 'f9'] }];
    const said = async (first: Reply, blocks: typeof older, ids: string[]) => { const r = await start([first, { json: answer(blocks, { headline, headlineCitationIds: ids }) }], ask).result; assert.equal(r.outcome, 'VERIFIED'); return r.answer.sections.flatMap((s) => s.blocks.map((b) => b.text)); };
    const want = ['revenue was ₹5,200 crore in the year to 31 March 2026, against ₹4,600 crore', 'net profit was ₹510 crore in the year to 31 March 2026, against ₹480 crore', 'ROCE was 21.4% in the year to 31 March 2026, against 23.1%'];
    const from = await said(all, older, ['f1', 'f4', 'f7']);
    for (const w of want) assert.equal(from.filter((t) => t.includes(w)).length, 1, `${w}: ${from.join(' | ')}`);
    assert.ok(!from.some((t) => /2024/.test(t)));
    const lone = await said({ tools: [{ name: 'getFacts', input: { instrumentId: EXAMPLE.id, metricKeys: keys, periods: 1 } }] }, [], ['f1', 'f2', 'f3']);
    for (const w of want) assert.equal(lone.filter((t) => t.includes(w)).length, 1, `${w}: ${lone.join(' | ')}`);
  });
  describe('the look-up of the year before', () => {
    const at = (value: number | null, y: number): MetricPoint => ({ key: 'roce', periodType: 'ANNUAL', periodEnd: `${y}-03-31`, value, currency: null, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', reason: value === null ? 'Not reported' : null, formulaVersion: 't@1', provenance: null });
    const headline = 'ROCE was 21.4% in the year to 31 March 2026.', step = /21\.4% in the year to 31 March 2026, against 23\.1% in the year to 31 March 2025/;
    /** The first call is the model's, every later one is ours. */
    const ask = (first: MetricPoint[], later: (limit: number) => Promise<MetricPoint[]>, over: Partial<CopilotInput> = {}) => {
      const deps = fakeDeps({ runtime: mockRuntime([getRoce, { json: answer([], { headline }) }]).runtime });
      let calls = 0;
      return runCopilot({ ...plainInput('Example ROCE'), ...over }, { ...deps, market: { ...deps.market, getMetrics: async (_id, _keys, o) => (calls++ ? later(o?.limit ?? 12) : first) } });
    };
    const said = (r: Awaited<ReturnType<typeof ask>>) => r.answer.sections.flatMap((s) => s.blocks.map((b) => b.text)).join(' ');
    it('is made when only an older year is held, and passes a newest year without a figure', async () => {
      const all = [at(21.4, 2026), at(23.1, 2025), at(24.6, 2024)];
      assert.match(said(await ask([all[0]!, all[2]!], async (n) => all.slice(0, n))), step);
      const gap = [at(null, 2028), at(null, 2027), ...all];
      assert.match(said(await ask([all[0]!], async (n) => gap.slice(0, n))), step);
    });
    it('does not hold up a finished answer', { timeout: 5000 }, async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const r = await ask([at(21.4, 2026)], () => { setImmediate(() => t.mock.timers.tick(8000)); return new Promise(() => undefined); });
      assert.deepEqual([r.outcome, r.answer.headline, r.answer.sections], ['VERIFIED', headline, []]);
    });
    it('stops when the reader cancels', { timeout: 5000 }, async () => {
      const stop = new AbortController(), r = await ask([at(21.4, 2026)], () => { setImmediate(() => stop.abort()); return new Promise(() => undefined); }, { signal: stop.signal });
      assert.equal(r.cancelled, true);
    });
  });
  describe('when the rules missed a question for advice', () => {
    const asks = (over: Partial<Answer> = {}) => ({ json: { ...answer([good], over), asksForAdvice: true } });
    it('puts our note first, keeps the checked answer, and pays for no extra call', async () => {
      const { result, mock } = start([getRoce, asks()], { question: 'Do you think Example has legs?' });
      const r = await result;
      assert.deepEqual([r.outcome, r.validation.advice, r.answer.gaps[0], r.answer.sections[0].blocks[0].text, mock.primary.calls()], ['VERIFIED', 'model', NO_ADVICE_NOTE, good.text, 2]);
      assert.ok(!('asksForAdvice' in r.answer));
      assert.match(mock.primary.seen[0], /asksForAdvice: judge the reader's question only/);
    });
    it('never takes back what the rules decided, whatever the model or a document says', async () => {
      const search: Reply = { tools: [{ name: 'searchFilings', input: { query: 'plants power costs', instrumentIds: [EXAMPLE.id] } }, ...getRoce.tools] };
      const r = await start([search, { json: { ...answer([good]), asksForAdvice: false } }], { question: 'Should I buy Example?', reframe: true }).result;
      // With one side only, two are not promised.
      assert.deepEqual([r.validation.advice, r.answer.gaps[0]], ['rules', NO_ADVICE_NOTE]);
      const debt: Reply = { tools: [{ name: 'getFacts', input: { instrumentId: EXAMPLE.id, metricKeys: ['roce'], periods: 1 } }, { name: 'getFacts', input: { instrumentId: EXAMPLE.id, metricKeys: ['debt_to_equity'], periods: 1 } }] };
      const sides = [{ title: 'Evidence that supports the company', blocks: [{ text: 'The ROCE was 21.4%.', citationIds: ['f1'] }] }, { title: 'Evidence to worry about', blocks: [{ text: 'The debt to equity was 0.62.', citationIds: ['f2'] }] }];
      const two = await start([debt, { json: { ...answer([good], { headline: 'Here is the evidence on returns and debt.', headlineCitationIds: ['f1', 'f2'], sections: sides }), asksForAdvice: false } }], { question: 'Should I buy Example?', reframe: true }).result;
      assert.deepEqual([two.answer.gaps[0], two.answer.sections.length], [REFRAME_NOTE, 2], JSON.stringify(two.answer));
    });
    it('keeps the note when the draft is repaired, or nothing of it is left', async () => {
      const repaired = await start([getRoce, { json: { ...answer([good, bad]), asksForAdvice: true } }, { json: answer([good]) }]).result;
      assert.deepEqual([repaired.validation.repaired, repaired.answer.gaps[0]], [true, NO_ADVICE_NOTE]);
      for (const blocks of [[], [bad]]) { const r: Awaited<ReturnType<typeof runCopilot>> = await start([getRoce, { json: { ...answer(blocks, { headline: 'Buy it.', headlineCitationIds: blocks.length ? ['f1'] : [] }), asksForAdvice: true } }]).result; assert.equal(r.outcome, 'FACTS_ONLY'); assert.match(r.answer.gaps[0], /^We don’t tell you whether to buy, sell or hold\./); }
    });
    it('shows no verdict and no pick in the headline', async () => {
      const both: Reply = { tools: [{ name: 'getFacts', input: { instrumentId: EXAMPLE.id, metricKeys: ['roce'], periods: 1 } }, { name: 'getFacts', input: { instrumentId: US.id, metricKeys: ['roce'], periods: 1 } }] };
      const blocks = [{ text: 'Example Industries had a ROCE of 21.4%.', citationIds: ['f1'] }, { text: 'Sample Software had a ROCE of 18.2%.', citationIds: ['f2'] }];
      for (const headline of ['Example Industries had a higher ROCE than Sample Software: 21.4% against 18.2%.', 'Example Industries had a ROCE of 21.4%.']) {
        const reply = (asksForAdvice: boolean) => ({ json: { ...answer(blocks, { headline, headlineCitationIds: headline.includes('higher') ? ['f1', 'f2'] : ['f1'] }), asksForAdvice } });
        const over = { question: 'Which has legs?', instruments: [EXAMPLE, US] };
        assert.equal((await start([both, reply(true)], over).result).answer.headline, 'Here is what the sources support.');
        assert.equal((await start([both, reply(false)], over).result).answer.headline, headline);
      }
      // The other company may be there through its filing alone.
      const words: Reply = { tools: [{ name: 'getFacts', input: { instrumentId: EXAMPLE.id, metricKeys: ['roce'], periods: 1 } }, { name: 'searchFilings', input: { query: 'deposit costs loan yields margin', instrumentIds: [BANK.id] } }] };
      const mixed = [blocks[0], { text: 'Example Bank’s margin fell because deposit costs rose faster than loan yields.', citationIds: ['p1'] }];
      const seen = await start([words, { json: { ...answer(mixed, { headline: 'Example Industries had a ROCE of 21.4%.', headlineCitationIds: ['f1'] }), asksForAdvice: true } }], { question: 'Which has legs?', instruments: [EXAMPLE, BANK] }).result;
      assert.deepEqual([seen.answer.headline, seen.answer.sections[0].blocks.length], ['Here is what the sources support.', 2]);
      const buy = await start([getRoce, { json: { ...answer([good, { text: 'This is a good buy.', citationIds: ['f1'] }]), asksForAdvice: true } }]).result;
      assert.doesNotMatch(JSON.stringify({ ...buy.answer, gaps: buy.answer.gaps.slice(1) }), /good buy/);
    });
    it('is asked of the writer of a report too, and does not count as a reply without it', async () => {
      const worker: Reply = { json: { findings: [{ text: good.text, citationIds: good.citationIds }], gaps: [] } };
      const script = (_: number, p: string): Reply => (p.includes('one of several researchers') ? (p.includes('"role":"tool"') ? worker : getRoce) : { json: { ...answer([good]), asksForAdvice: true } });
      const r = await start(script, { depth: 'deep', plan: { steps: ['Look up ROCE for the last years'], sections: ['chart'] }, question: 'Full report: does Example have legs?' }).result;
      assert.deepEqual([r.outcome, r.answer.gaps[0]], ['VERIFIED', NO_ADVICE_NOTE]);
      const silent = await start([getRoce, { text: JSON.stringify(answer([good])) }]).result;
      assert.equal(silent.outcome, 'FACTS_ONLY');
    });
  });
  it('drops a yes and keeps the claim, without a second call', async () => {
    const { result, mock } = start([getRoce, { json: answer([{ ...good, text: `Yes, ${good.text}` }], { headline: 'No, ROCE was 21.4% in the latest year.' }) }]);
    const r = await result;
    assert.deepEqual([r.outcome, r.answer.headline, r.answer.sections[0].blocks[0].text, mock.primary.calls()], ['VERIFIED', 'ROCE was 21.4% in the latest year.', good.text, 2]);
  });
  it('does not pay for a repair of nothing', async () => {
    const { result, mock } = start([getRoce, { json: answer([], { headline: 'We have no answer.', headlineCitationIds: [], gaps: ['Revenue by region is not in the sources.'] }) }]);
    const r = await result;
    assert.deepEqual([r.outcome, r.chargeable, r.validation.reason, mock.primary.calls()], ['FACTS_ONLY', false, 'nothing_to_support', 2]);
  });
  it('does not charge for an answer that only says what we lack', async () => {
    const missing: Reply = { tools: [{ name: 'getFacts', input: { instrumentId: EXAMPLE.id, metricKeys: ['gross_margin', 'roce'], periods: 1 } }] };
    const deps = fakeDeps(), { getMetrics } = deps.market;
    deps.market = { ...deps.market, getMetrics: async (id, keys, o) => [...await getMetrics(id, keys, o), { ...(await getMetrics(id, ['roce'], { limit: 1 }))[0], key: 'gross_margin', value: null, status: 'INSUFFICIENT_DATA', reason: 'Not reported' }] };
    const said = 'Example Industries’s gross margin is not available.';
    const { runtime } = mockRuntime([missing, { json: answer([{ text: said, citationIds: ['f1'] }], { headline: said, headlineCitationIds: ['f1'] }) }]);
    const r = await runCopilot({ allowEmbedding: false, runId: 'r', userId: 'u', question: 'What is the gross margin?', depth: 'quick', instruments: [EXAMPLE], includePortfolio: false, reframe: false, history: [], lens: null, signal: new AbortController().signal, onProgress: () => undefined, onStep: () => undefined }, { ...deps, runtime });
    assert.deepEqual([r.outcome, r.chargeable, r.answer.headline], ['VERIFIED', false, said]);
  });
  it('falls back to plain facts when nothing survives', async () => {
    const r = await start([getRoce, { json: answer([bad]) }, { json: answer([bad]) }]).result;
    assert.equal(r.outcome, 'FACTS_ONLY');
    assert.equal(r.chargeable, false);
    assert.equal(r.validation.reason, 'nothing_supported');
    assert.ok(r.answer.sections.length > 0 && !JSON.stringify(r.answer).includes('30%'));
  });
  it('must look something up before it writes, and says so when it did not', async () => {
    const { result, mock } = start([getRoce, { json: answer([good]) }]);
    await result;
    const choices = mock.primary.model.doGenerateCalls.map((c) => c.toolChoice?.type);
    assert.deepEqual(choices, ['required', 'auto']);
  });
  it('names the companies and documents of the conversation, which are no evidence', async () => {
    const { result, mock } = start([getRoce, { json: answer([good]) }], { instruments: [], recent: [BANK, EXAMPLE], ownDocuments: ['My note'], question: 'And its ROCE?' });
    await result;
    for (const words of [EXAMPLE.id, 'about the last one only', 'Earlier answers are not evidence', 'My note', 'call searchFilings']) assert.ok(mock.primary.seen[0].includes(words), words);
  });
  it('answers about the company a question names, not the last one spoken of', async () => {
    const brief = async (over: Partial<CopilotInput>) => { const { result, mock } = start([getRoce, { json: answer([good]) }], { recent: [BANK], ...over }); await result; return mock.primary.seen[0]; };
    for (const over of [{ instruments: [], named: [EXAMPLE] }, { instruments: [EXAMPLE] }]) { const b = await brief(over); assert.ok(b.includes('answer about that one') && !b.includes('about the last one only')); }
  });
  it('keeps the answer when a look-up for what is missing fails', async () => {
    const deps = fakeDeps(), { getMetrics } = deps.market;
    deps.market = { ...deps.market, getMetrics: async (id, keys, o) => { if (keys?.includes('gross_margin')) throw new Error('gone'); return getMetrics(id, keys, o); } };
    const { runtime } = mockRuntime([getRoce, { json: answer([good], { gaps: ['Gross margin for Example Industries is not in the sources.'] }) }]);
    const r = await runCopilot(plainInput('What are the ROCE and gross margin?'), { ...deps, runtime });
    assert.deepEqual([r.outcome, r.answer.sections[0].blocks[0].text, r.answer.gaps], ['VERIFIED', good.text, ['Not in the sources we have: gross margin for Example Industries.']]);
  });
  it('looks for the year that is said to be missing', async () => {
    const missing = (year: string) => ({ json: answer([good], { gaps: [`Debt to equity for Example Industries for ${year} is not in the sources.`] }) });
    const run = async (year: string) => (await start([getRoce, missing(year)], { question: `ROCE, and debt to equity in ${year}?` }).result);
    const [have, lack] = [await run('FY2024'), await run('FY2011')];
    assert.deepEqual([have.answer.gaps, lack.answer.gaps], [[], ['Not in the sources we have: debt to equity for Example Industries for FY2011.']]);
    assert.ok(have.evidence.facts.some((f) => f.metricKeys?.[0] === 'debt_to_equity' && f.periodEnd?.startsWith('2024')));
  });
  describe('when the draft calls missing what we have', () => {
    const lacks = (gaps: string[], over: Partial<Answer> = {}) => ({ json: answer([good], { gaps, ...over }) });
    const texts = (r: Awaited<ReturnType<typeof runCopilot>>) => r.answer.sections.flatMap((s) => s.blocks);
    const labels = (r: Awaited<ReturnType<typeof runCopilot>>, ids: string[]) => ids.map((id) => { const c = r.citations.find((x) => x.id === id); return c?.type === 'fact' ? `${c.label} ${c.display}` : 'no source'; });
    it('says the figure with its source, for the year that was named or the newest', async () => {
      const said = async (year: string, gap: string, question: string) => { const r = await start([getRoce, lacks([gap])], { question }).result; const b = texts(r).at(-1)!; return [r.outcome, texts(r).length, b.text, ...labels(r, b.citationIds), r.answer.gaps.length, year]; };
      assert.deepEqual(await said('', 'Debt to equity for Example Industries is not in the sources.', 'What are the ROCE and the debt to equity?'), ['VERIFIED', 2, 'Example Industries’ debt to equity was 0.62 in the year to 31 March 2026.', 'Example Industries: Debt to equity, year to 31 March 2026 0.62', 0, '']);
      assert.deepEqual(await said('FY2024', 'Debt to equity for Example Industries for FY2024 is not in the sources.', 'What are the ROCE and the debt to equity in FY2024?'), ['VERIFIED', 2, 'Example Industries’ debt to equity was 0.35 in the year to 31 March 2024.', 'Example Industries: Debt to equity, year to 31 March 2024 0.35', 0, 'FY2024']);
      assert.equal((await said('', 'Net profit for Example Industries is not in the sources.', 'What are the ROCE and the net profit?'))[2], 'Example Industries’ net profit was ₹510 crore in the year to 31 March 2026.');
    });
    it('groups a measure of several companies', async () => {
      const r = await start([getRoce, lacks(['Gross bad loans for Example Bank is not in the sources.', 'Gross bad loans for Example Finance is not in the sources.'])], { question: 'What are the ROCE, and the gross NPA of the two lenders?', named: [BANK, NBFC] }).result;
      assert.deepEqual([texts(r).length, texts(r).at(-1)!.text, texts(r).at(-1)!.citationIds.length], [2, 'Example Bank’s gross bad loans were 2.1% in the year to 31 March 2026. Example Finance’s gross bad loans were 3.4% in the year to 31 March 2026.', 2]);
      assert.deepEqual(r.answer.gaps, []);
    });
    it('says nothing twice, and nothing that was not asked', async () => {
      const twice = await start([getRoce, lacks(['ROCE for Example Industries is not in the sources.'])], { question: 'What is the ROCE?' }).result;
      const headline = await start([getRoce, lacks(['ROCE for Example Industries is not in the sources.'], { sections: [{ title: 'Returns', blocks: [{ text: 'ROCE was 23.1% in the year to 31 March 2025.', citationIds: ['f2'] }] }] })], { question: 'What is the ROCE?' }).result;
      const unasked = await start([getRoce, lacks(['Debt to equity for Example Industries is not in the sources.', 'ROCE by region for Example Industries is not in the sources.'])], { question: 'What is the ROCE?' }).result;
      assert.deepEqual([twice, headline, unasked].map((r) => texts(r).length), [1, 1, 1]);
    });
    it('keeps the figure when the draft is repaired', async () => {
      const gap = 'Debt to equity for Example Industries is not in the sources.';
      const r = await start([getRoce, { json: answer([good, bad], { gaps: [gap] }) }, { json: answer([good]) }], { question: 'What are the ROCE and the debt to equity?' }).result;
      assert.equal(r.validation.repaired, true);
      assert.match(texts(r).at(-1)!.text, /debt to equity was 0\.62/);
    });
    it('does not say beside a figure of a year that there is none', async () => {
      const r = await start([{ tools: [{ name: 'resolveCompany', input: { query: 'Example' } }] }, { json: answer([], { headline: '', headlineCitationIds: [], gaps: ['ROCE for Example Industries for FY2023 is not in the sources.'] }) }], { question: 'What was the ROCE of Example Industries in FY2023?' }).result;
      assert.match(JSON.stringify(r.answer.sections), /ROCE was 25\.2% in the year to 31 March 2023/);
      assert.doesNotMatch(r.answer.gaps.join(), /not for 2023|Not in the sources/);
    });
    it('says it among the plain figures too', async () => {
      const r = await start([{ tools: [{ name: 'resolveCompany', input: { query: 'Example' } }] }, { json: answer([], { headline: '', headlineCitationIds: [], gaps: ['Gross bad loans for Example Bank is not in the sources.'] }) }], { question: 'What are the ROCE of Example Industries and the gross NPA of Example Bank?', named: [EXAMPLE, BANK] }).result;
      const hits = texts(r).filter((b) => /2\.1%/.test(b.text));
      assert.deepEqual([r.outcome, hits.length, labels(r, hits[0]?.citationIds ?? []), r.answer.gaps.filter((g) => g.startsWith('Not in'))], ['FACTS_ONLY', 1, ['Example Bank: Gross bad loans, year to 31 March 2026 2.1%'], []]);
    });
  });
  it('does not call missing what the plain figures show', async () => {
    const r = await start([{ tools: [{ name: 'resolveCompany', input: { query: 'Example' } }] }, { json: answer([], { headline: '', headlineCitationIds: [], gaps: ['ROCE for Example Industries is not in the sources.', 'ROCE for Example Industries for FY2011 is not in the sources.'] }) }], { question: 'What is the ROCE?' }).result;
    assert.equal(r.outcome, 'FACTS_ONLY');
    assert.match(JSON.stringify(r.answer.sections), /ROCE/);
    assert.deepEqual(r.answer.gaps.filter((g) => g.startsWith('Not in the sources')), ['Not in the sources we have: ROCE for Example Industries for FY2011.']);
  });
  it('cannot cite evidence it never fetched', async () => {
    const r = await start([{ json: answer([good]) }]).result;
    assert.equal(r.outcome, 'FACTS_ONLY');
  });
  it('uses the fallback model when the first one fails', async () => {
    const down = new APICallError({ message: 'down', url: 'https://example.invalid', requestBodyValues: {}, statusCode: 500, isRetryable: false });
    const { result, mock } = start([{ error: down }], {}, { fallback: [getRoce, { json: answer([good]) }] });
    const r = await result;
    assert.equal(r.outcome, 'VERIFIED');
    assert.equal(r.modelId, 'google/gemini-3.8-flash');
    assert.equal(mock.primary.calls(), 1);
  });
  it('shows facts when every model fails or writes nonsense', async () => {
    const r = await start([{ text: 'not json' }], {}, { fallback: [{ text: 'still not json' }] }).result;
    assert.equal(r.outcome, 'FACTS_ONLY');
    assert.equal(r.validation.reason, 'ai_no_output');
    assert.ok(r.usage.inputTokens > 0, 'failed attempts still count');
  });
  it('stops calling tools at the step limit', async () => {
    const { result, mock } = start(() => getRoce);
    assert.equal((await result).outcome, 'FACTS_ONLY');
    assert.ok(mock.primary.calls() <= 8, String(mock.primary.calls()));
  });
  it('stops at the cost ceiling', async () => {
    const { result, mock } = start(() => getRoce, {}, { tokens: { input: 60_000, output: 100 } });
    assert.equal((await result).outcome, 'FACTS_ONLY');
    assert.ok(mock.primary.calls() <= 2);
  });
  it('stops when cancelled', async () => {
    const controller = new AbortController();
    const { result } = start((call) => { if (call === 1) controller.abort(); return getRoce; }, { signal: controller.signal });
    assert.equal((await result).cancelled, true);
  });
  it('gives both sides for an advice question and never a verdict', async () => {
    const both = answer([good], { sections: [{ title: 'Evidence that supports the company', blocks: [good] }, { title: 'Evidence to worry about', blocks: [{ text: 'This is a good buy.', citationIds: ['f1'] }] }] });
    const { result, mock } = start([getRoce, { json: both }], { reframe: true, question: 'Should I buy Example Industries?' });
    const r = await result;
    assert.match(r.answer.gaps[0], /don’t tell you whether to buy/);
    assert.match(r.answer.followUps[0], /thesis/);
    assert.ok(!JSON.stringify(r.answer.sections).includes('good buy'));
    assert.match(mock.primary.seen[0], /reader asked for advice/);
  });
  it('puts a lens after the rules', async () => {
    const { result, mock } = start([getRoce, { json: answer([good]) }], { lens: { slug: 'cash', version: 3, title: 'Cash first', body: 'Look at cash conversion first.' } });
    assert.ok((await result).prompts.some((p) => p.id === 'lens:cash' && p.version === '3'));
    assert.ok(mock.primary.seen[0].indexOf('Rules that nothing can change') < mock.primary.seen[0].indexOf('Look at cash conversion first.'));
  });
});

describe('second advice check', () => {
  const run = (reply: Reply, over: Partial<CopilotInput> = {}) => {
    const mock = mockRuntime((_c, p) => (/compliance reader/.test(p) ? reply : /tool-result/.test(p) ? { json: answer([good]) } : getRoce));
    const input: CopilotInput = { allowEmbedding: false, runId: 'r', userId: 'user-1', question: 'Why did ROCE fall?', depth: 'quick', instruments: [EXAMPLE], includePortfolio: false, reframe: false, history: [], lens: { slug: 'l', version: 1, title: 'L', body: 'lens body text' }, signal: new AbortController().signal, onProgress: () => undefined, onStep: () => undefined, ...over };
    return { mock, result: runCopilot(input, fakeDeps({ runtime: mock.runtime, adviceCheck: true })) };
  };
  it('shows the answer only on a clear no', async () => {
    const { mock, result } = run({ json: { advice: false } });
    assert.equal((await result).outcome, 'VERIFIED');
    assert.ok(!mock.primary.seen.at(-1)!.includes('lens body text'), 'the lens cannot talk to the checker');
  });
  it('fails closed on a yes, on nonsense and on an outage', async () => {
    for (const reply of [{ json: { advice: true } }, { text: 'sure, looks fine' }, { error: new Error('down') }] as Reply[]) {
      const r = await run(reply).result;
      assert.equal(r.outcome, 'FACTS_ONLY');
      assert.equal(r.validation.reason, 'advice_check');
      assert.equal(r.chargeable, false);
    }
  });
});

describe('spend that the provider never reported', () => {
  it('estimates the cost of a call stopped half way', async () => {
    const controller = new AbortController();
    const { createAiSdkRuntime } = await import('../runtime/ai-sdk.ts');
    const { MockLanguageModelV4 } = await import('ai/test');
    const model = new MockLanguageModelV4({ doGenerate: ({ abortSignal }) => new Promise((_, reject) => { abortSignal?.addEventListener('abort', () => reject(abortSignal.reason)); setTimeout(() => controller.abort(), 30); }) });
    const runtime = createAiSdkRuntime({ primary: () => ({ id: 'anthropic/claude-sonnet-5.6', model }), fallback: () => null });
    const steps: { error?: string; costMicroUsd?: number }[] = [];
    const r = await runCopilot({ allowEmbedding: false, runId: 'r', userId: 'user-1', question: 'Why did ROCE fall?', depth: 'deep', instruments: [EXAMPLE], includePortfolio: false, reframe: false, history: [], lens: null, signal: controller.signal, onProgress: () => undefined, onStep: (s) => steps.push(s) }, fakeDeps({ runtime }));
    assert.equal(r.cancelled, true);
    assert.ok(r.usage.costMicroUsd > 500 && r.usage.inputTokens > 200, JSON.stringify(r.usage));
    assert.equal(steps[0].error, 'aborted_estimate');
  });
});

describe('spend on a reply we cannot read', () => {
  const ask = async (reply: Reply) => {
    const steps: StepInfo[] = [];
    const r = await runPlanner({ allowEmbedding: false, runId: 'r', userId: 'user-1', question: 'Why did ROCE fall?', depth: 'deep', instruments: [EXAMPLE], includePortfolio: false, reframe: false, history: [], lens: null, signal: new AbortController().signal, onProgress: () => undefined, onStep: (s) => steps.push(s) }, fakeDeps({ runtime: mockRuntime([reply]).runtime }));
    return { r, steps };
  };
  it('is counted when the model calls a tool it was not given', async () => {
    const { steps } = await ask({ tools: [{ name: 'getFacts', input: {} }] });
    assert.equal(steps.length, 1);
    assert.ok((steps[0].costMicroUsd ?? 0) > 0);
    assert.equal(steps[0].error, 'unreported_estimate');
  });
  it('is nothing when the provider refused the request', async () => {
    const { steps } = await ask({ error: new APICallError({ message: 'no', url: 'https://example.test', requestBodyValues: {}, statusCode: 400, isRetryable: false }) });
    assert.deepEqual(steps, []);
  });
});

describe('full reports', () => {
  const plan: Reply = { json: { steps: ['Look up how ROCE moved', 'Read what the latest report says about returns', 'Buy the shares now', 'Compare it with 40% returns elsewhere'], sections: ['chart', 'quotes'] } };
  const route = (worker: (prompt: string) => Reply, writer: Reply) => (_: number, prompt: string): Reply => {
    if (/Plan a research memo/.test(prompt)) return plan;
    if (/Write the memo from the findings/.test(prompt)) return writer;
    if (/A checker rejected parts/.test(prompt)) return writer;
    return worker(prompt);
  };
  const finding = { json: { findings: [{ text: 'ROCE was 21.4%.', citationIds: ['f1'] }, { text: 'ROCE will hit 40%.', citationIds: ['f1'] }], gaps: [] } };
  it('plans, reads in parallel, and gives the writer only checked findings', async () => {
    const { result, mock, stages } = start(route((p) => (/tool-result|tool-call/.test(p) ? finding : getRoce), { json: answer([{ text: 'ROCE was 21.4%.', citationIds: ['f1'] }]) }), { depth: 'deep' });
    const r = await result;
    assert.equal(r.outcome, 'VERIFIED');
    assert.equal(stages[0], 'planning');
    assert.ok(stages.includes('writing'));
    const writerPrompt = mock.primary.seen.find((p) => /Write the memo/.test(p))!;
    assert.ok(writerPrompt.includes('ROCE was 21.4%') && !writerPrompt.includes('40%'));
  });
  const planned = (replies: Parameters<typeof mockRuntime>[0], over: Partial<CopilotInput> = {}) => {
    const mock = mockRuntime(replies);
    const input: CopilotInput = { allowEmbedding: false, runId: 'r', userId: 'user-1', question: 'Why did ROCE fall?', depth: 'deep', instruments: [EXAMPLE], includePortfolio: false, reframe: false, history: [], lens: null, signal: new AbortController().signal, onProgress: () => undefined, onStep: () => undefined, ...over };
    return { mock, result: runPlanner(input, fakeDeps({ runtime: mock.runtime })) };
  };
  it('makes a plan of 3 to 6 plain steps, without advice or figures, and reads nothing', async () => {
    const { mock, result } = planned([plan]);
    const r = await result;
    assert.deepEqual(r.plan?.steps.slice(0, 2), ['Look up how ROCE moved', 'Read what the latest report says about returns']);
    assert.equal(r.plan?.steps.length, 3);
    assert.ok(!/Buy|40%/.test(JSON.stringify(r.plan)));
    assert.deepEqual(r.plan?.sections, ['chart', 'quotes']);
    assert.equal(mock.primary.calls(), 1);
    assert.ok(r.prompts.some((p) => p.id === 'planner' && p.version === '3.0.0'));
  });
  it('has a usual plan when the planner fails, and none when it was stopped', async () => {
    assert.equal((await planned([{ text: 'nonsense' }]).result).plan?.steps.length, 3);
    const controller = new AbortController();
    controller.abort();
    assert.equal((await planned([plan], { signal: controller.signal }).result).plan, null);
  });
  it('works through the approved steps and no others', async () => {
    const { result, mock } = start(route((p) => (/tool-result|tool-call/.test(p) ? finding : getRoce), { json: answer([{ text: 'ROCE was 21.4%.', citationIds: ['f1'] }]) }), { depth: 'deep', plan: { steps: ['Only look at ROCE', ...Array.from({ length: 5 }, (_, i) => `Step number ${'abcde'[i]}`)], sections: ['chart'] } });
    assert.equal((await result).outcome, 'VERIFIED');
    assert.ok(!mock.primary.seen.some((p) => /Plan a research memo/.test(p)), 'it was planned already');
    assert.equal(new Set(mock.primary.seen.flatMap((p) => /Your task:(.*?)"/.exec(p)?.[1] ?? [])).size, 6, 'one researcher for each step');
    assert.ok(mock.primary.seen.find((p) => /Write the memo/.test(p))!.includes('1. Only look at ROCE'));
  });
  it('shows checked findings when the writer fails', async () => {
    const r = await start(route((p) => (/tool-result|tool-call/.test(p) ? finding : getRoce), { text: 'broken' }), { depth: 'deep' }).result;
    assert.notEqual(r.outcome, 'FACTS_ONLY');
    assert.ok(r.answer.gaps.some((g) => /did not finish/.test(g)));
  });
  const nbfcFacts: Reply = { tools: [{ name: 'getFacts', input: { instrumentId: NBFC.id, metricKeys: ['gross_npa', 'nim'], periods: 2 } }] };
  const READS = 'Read what the latest annual report says about the main risks', EARLIER = 'Read what last year’s annual report said, to see what has changed';
  it('promises only what we can do for that company', async () => {
    const wish: Reply = { json: { steps: ['Look up bad loans and the margin', READS, EARLIER, 'Look for warnings from the auditor'], sections: ['tiles', 'redFlags', 'quotes', 'note'] } };
    const none = planned([wish], { instruments: [NBFC] }), p = (await none.result).plan!;
    assert.ok(p.steps.length >= 3 && !/annual report|auditor/i.test(p.steps.join()), p.steps.join('; '));
    assert.deepEqual(p.sections, ['tiles', 'redFlags']);
    assert.match(none.mock.primary.seen[0], /Example Finance[^\n]*no report/i);
    // One report can be read, but not compared with an earlier one.
    const one = (await planned([wish], { instruments: [BANK] }).result).plan!;
    assert.ok(one.steps.includes(READS) && !one.steps.includes(EARLIER) && one.sections.includes('quotes'));
    const two = (await planned([wish]).result).plan!;
    assert.ok(two.steps.includes(READS) && two.steps.includes(EARLIER));
  });
  it('names each step it could not do and why, and asks nobody to do the impossible', async () => {
    const steps = ['Look up bad loans', READS, 'Look up the lending margin', 'Look at funding'];
    const worker = (p: string): Reply => (/Your task:[^"]*margin/.test(p) ? { error: new Error('down') } : /Your task:[^"]*funding/.test(p) ? { json: { findings: [], gaps: [] } } : /tool-result|tool-call/.test(p) ? { json: { findings: [{ text: 'Gross bad loans were 3.4%.', citationIds: ['f1'] }], gaps: [] } } : nbfcFacts);
    const { result, mock } = start(route(worker, { json: answer([{ text: 'Gross bad loans were 3.4%.', citationIds: ['f1'] }], { headline: 'Gross bad loans were 3.4%.' }) }), { depth: 'deep', instruments: [NBFC], question: 'Is Example Finance healthy?', plan: { steps, sections: ['tiles'] } });
    const r = await result, notes = r.answer.gaps.join('\n');
    assert.match(notes, /Step 2 .*main risks.*no report of Example Finance/);
    assert.match(notes, /Step 3 .*lending margin.*did not finish/);
    assert.match(notes, /Step 4 .*funding.*found nothing/);
    assert.ok(!/Step 1 /.test(notes));
    assert.ok(!mock.primary.seen.some((p) => /Your task:[^"]*main risks/.test(p)));
    assert.equal(r.chargeable, false, 'three of four steps are missing');
  });
  it('puts back what a step found when the writer leaves it out', async () => {
    const worker = (p: string): Reply => { const nim = /Your task:[^"]*margin/.test(p); return /tool-result|tool-call/.test(p) ? { json: { findings: [nim ? { text: 'Net interest margin was 8.9%.', citationIds: ['f3'] } : { text: 'Gross bad loans were 3.4%.', citationIds: ['f1'] }], gaps: [] } } : nbfcFacts; };
    const r = await start(route(worker, { json: answer([{ text: 'Gross bad loans were 3.4%.', citationIds: ['f1'] }], { headline: 'Gross bad loans were 3.4%.' }) }), { depth: 'deep', instruments: [NBFC], question: 'Is Example Finance healthy?', plan: { steps: ['Look up bad loans', 'Look up the lending margin'], sections: ['tiles'] } }).result;
    assert.ok(JSON.stringify(r.answer.sections).includes('8.9%'));
    assert.ok(!r.answer.gaps.some((g) => /^Step/.test(g)), r.answer.gaps.join());
    assert.equal(r.chargeable, true);
  });
  it('puts back a measure that a step found and the writer passed over, but says nothing twice', async () => {
    const found = [{ text: 'Gross bad loans were 3.4%.', citationIds: ['f1'] }, { text: 'Gross bad loans were 3.4%, against 2.9% a year earlier.', citationIds: ['f1', 'f2'] }, { text: 'Net interest margin was 8.9%.', citationIds: ['f3'] }];
    const r = await start(route((p) => (/tool-result|tool-call/.test(p) ? { json: { findings: found, gaps: [] } } : nbfcFacts), { json: answer([{ text: 'Gross bad loans were 3.4%.', citationIds: ['f1'] }], { headline: 'Gross bad loans were 3.4%.' }) }), { depth: 'deep', instruments: [NBFC], question: 'Is Example Finance healthy?', plan: { steps: ['Look up bad loans and the margin'], sections: ['tiles'] } }).result;
    const said = JSON.stringify(r.answer.sections);
    // What changed in the newest year is told once, with the year before.
    assert.deepEqual(['8.9%', '3.4%', '2.9%'].map((x) => said.split(x).length - 1), [1, 1, 1], said);
  });
  it('charges nothing for a report that was not written', async () => {
    const r = await start(route((p) => (/tool-result|tool-call/.test(p) ? finding : getRoce), { text: 'broken' }), { depth: 'deep' }).result;
    assert.equal(r.chargeable, false);
  });
});

describe('an answer that could not be supported', () => {
  it('promises no figures when there are none', async () => {
    const { EMPTY } = await import('../testing/fixtures.ts');
    const r = await start(() => ({ text: 'broken' }), { instruments: [EMPTY], question: 'How is it doing?' }).result;
    assert.ok(!r.answer.sections.length && !/here are the figures/.test(r.answer.gaps.join()), r.answer.gaps.join());
    assert.match(r.answer.gaps[0], /did not use your allowance/);
  });
});

describe('a guide', () => {
  const lens = (body: string) => ({ slug: 'bank', version: 1, title: 'Bank', body });
  const facts: Reply = { tools: [{ name: 'getFacts', input: { instrumentId: BANK.id, metricKeys: ['gross_npa'], periods: 2 } }] };
  const short = answer([{ text: 'Gross bad loans were 2.1%, against 2.6% a year earlier.', citationIds: ['f1', 'f2'] }], { headline: 'Gross bad loans were 2.1%.' });
  const run = (body: string) => start([facts, { json: short }], { instruments: [BANK], question: 'Are its bad loans rising?', lens: lens(body) }).result;
  it('has each measure it names answered or named as missing, whatever the model leaves out', async () => {
    const r = await run('Start with gross bad loans. Then look at credit cost and the CASA ratio. Use ROE last. Leave out debt to equity and net bad loans.');
    const said = r.answer.sections.flatMap((s) => s.blocks.map((b) => b.text)).join('\n');
    assert.match(said, /credit cost .*0\.7%/i);
    assert.match(said, /CASA ratio .*38\.5%/);
    assert.ok(!/net bad loans/i.test(said), 'told to leave it out');
    assert.match(r.answer.gaps.join('\n'), /guide.*ROE/i);
    assert.equal(said.match(/gross bad loans/gi)?.length, 1, 'nothing is said twice');
    assert.equal(r.outcome, 'VERIFIED');
  });
  it('has the direction said in words when it asks for that', async () => {
    const r = await run('Start with gross bad loans. Always say in words whether credit cost went up or down.');
    assert.match(JSON.stringify(r.answer.sections), /credit cost rose to 0\.7%[^"]*from 0\.6%/i);
    // A figure alone does not answer it.
    const half = { ...short, sections: [{ title: 'Returns', blocks: [...short.sections[0].blocks, { text: 'Credit cost was 0.7%.', citationIds: ['f3'] }] }] };
    const both: Reply = { tools: [{ name: 'getFacts', input: { instrumentId: BANK.id, metricKeys: ['gross_npa', 'credit_cost'], periods: 2 } }] };
    const again = await start([both, { json: half }], { instruments: [BANK], question: 'Are its bad loans rising?', lens: lens('Always say in words whether credit cost went up or down.') }).result;
    assert.match(JSON.stringify(again.answer.sections), /credit cost rose to 0\.7%/i);
  });
  it('says so when it asks for the words of a report and we have none', async () => {
    const nbfc: Reply = { tools: [{ name: 'getFacts', input: { instrumentId: NBFC.id, metricKeys: ['gross_npa'], periods: 1 } }] };
    const r = await start([nbfc, { json: answer([{ text: 'Gross bad loans were 3.4%.', citationIds: ['f1'] }], { headline: 'Gross bad loans were 3.4%.' }) }], { instruments: [NBFC], question: 'How are its loans?', lens: lens('Look at gross bad loans. If a report we hold talks about large borrowers, quote it with its source.') }).result;
    assert.match(r.answer.gaps.join('\n'), /guide.*report.*Example Finance/i);
  });
});
