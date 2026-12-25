import assert from 'node:assert/strict';
import test from 'node:test';
import type { AllowanceView, Citation, CompanyView, MetricPoint, MetricSeries } from '../../contracts/index.ts';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { canAfford, costText, exhaustedText } from './allowance.ts';
import { answerToText, splitGaps, sourceNumbers, type AnswerMessage } from './answer-text.ts';
import { alignQuotes, arrangeFacts, splitFacts } from './facts-table.ts';
import { FACTS_REFRAME_NOTE, LENDER_NOTE, WHAT_IF_NOTE } from '../../server/ai/policy/notes.ts';
import { createEventParser, readEvents } from './stream.ts';
import { inSentence, lastTwoYears, suggestQuestions } from './suggestions.ts';
import { questionOf } from './thread-order.ts';
import { reduceAsk, retiredGuide, STOPPED_NOTE, type AskState } from './ask-state.ts';

const sse = (o: object) => `data: ${JSON.stringify(o)}\n\n`;
const started = { type: 'started', runId: 'r1', conversationId: 'c1' };

test('events survive being cut at any byte', () => {
  const text = sse(started) + ': keep-alive\n\n' + sse({ type: 'progress', stage: 'reading', label: 'Reading' });
  for (let cut = 0; cut <= text.length; cut += 1) {
    const parse = createEventParser();
    const events = [...parse(text.slice(0, cut)), ...parse(text.slice(cut))];
    assert.deepEqual(events.map((e) => e.type), ['started', 'progress'], `cut at ${cut}`);
  }
});
test('bad and unknown events are ignored', () => {
  assert.deepEqual(createEventParser()('data: {nope\n\ndata: {"type":"draft","text":"x"}\n\n'), []);
});
test('a stream that stops early is reported as unfinished', async () => {
  const body = (text: string) => new Response(text).body!;
  assert.equal(await readEvents(body(sse(started)), () => undefined), false);
  assert.equal(await readEvents(body(sse(started) + sse({ type: 'error', code: 'X', message: 'm' })), () => undefined), true);
  const seen: string[] = [];
  assert.equal(await readEvents(body(sse({ type: 'error', code: 'X', message: 'm' }).trimEnd()), (e) => seen.push(e.type)), true);
  assert.deepEqual(seen, ['error']);
});

const provenance = { source: 'Test filing', sourceUrl: null, asOf: '2026-03-31', licence: 'TEST' } as const;
const fact = (id: string): Citation => ({ type: 'fact', id, label: `Label ${id}`, display: '1%', formulaVersion: null, provenance });
const message: AnswerMessage = {
  type: 'answer', outcome: 'VERIFIED', charged: true, modelLabel: null, disclosure: 'Not advice.', citations: [fact('f1'), fact('f2'), fact('unused')],
  answer: { headline: 'Head.', headlineCitationIds: ['f2', 'ghost'], sections: [{ title: 'S', blocks: [{ text: 'Block.', citationIds: ['f1', 'f2'] }] }], gaps: ['Gap.'], followUps: [] },
};
test('a quoted table row is copied as readable text', () => {
  const quoted = { ...message, answer: { ...message.answer, sections: [{ title: 'S', blocks: [{ text: 'Report: "Europe | 127,604 | 15%"', citationIds: ['f1'] }] }] } };
  const text = answerToText(quoted);
  assert.match(text, /Report: "Europe: 127,604; 15%"/);
  assert.doesNotMatch(text, / \| /);
});
test('copied text numbers sources like the screen does and keeps the disclosure', () => {
  assert.deepEqual([...sourceNumbers(message)], [['f2', 1], ['f1', 2]]);
  const text = answerToText(message, 'Q?');
  assert.match(text, /^Question: Q\?\n\nHead\. \[1\]\n\nS\nBlock\. \[2\]\[1\]/);
  assert.match(text, /Sources\n\[1\] Label f2: 1% \(Test filing, as of 2026-03-31\)\n\[2\] Label f1/);
  assert.doesNotMatch(text, /unused|ghost/);
  assert.match(text, /Not advice\.$/);
});
test('a facts-only answer is copied without a source on its opening line, and its reason is not listed as missing', () => {
  const reason = 'AI answers are not set up yet. Here are the figures and passages we found.';
  const text = answerToText({ ...message, outcome: 'FACTS_ONLY', answer: { ...message.answer, gaps: [FACTS_REFRAME_NOTE, reason, 'Not available: Borrowings.'] } });
  assert.match(text, new RegExp(`^Head\\.\n\n${FACTS_REFRAME_NOTE.replace(/[.?()]/g, '\\$&')}\n\nAI answers are not set up yet`));
  assert.match(text, /What we could not find\n- Not available: Borrowings\.\n\nSources/);
  assert.equal(text.split('AI answers are not set up').length, 2);
  const alone = answerToText({ ...message, outcome: 'FACTS_ONLY', answer: { ...message.answer, gaps: [reason] } });
  assert.doesNotMatch(alone, /could not find/);
});

const point = (key: string, periodEnd: string, value: number | null): MetricPoint => ({ key, periodType: 'ANNUAL', periodEnd, value, currency: null, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', reason: null, formulaVersion: 'v', provenance });
const series = (key: string, values: [string, number | null][]): MetricSeries => { const history = values.map(([d, v]) => point(key, d, v)); return { definition: METRIC_BY_KEY.get(key)!, latest: history[0] ?? null, history }; };
const company = (over: Partial<CompanyView>): CompanyView => ({
  instrument: { id: 'X:T', exchange: 'X', symbol: 'T', name: 'Testco', country: 'US', currency: 'USD', entityType: 'GENERAL', sector: null, coverage: true },
  about: null, quote: null, quoteUnavailableReason: null, metrics: [], redFlags: [], filings: [], events: [], guidance: [], peers: [], dataGaps: [], ...over,
});
test('nothing is suggested without data', () => assert.deepEqual(suggestQuestions(company({})), []));
test('a big margin move becomes a question with the real figures', () => {
  const [first] = suggestQuestions(company({ metrics: [series('operating_margin', [['2026-03-31', 11.8], ['2025-03-31', 16.2]])] }));
  assert.equal(first, 'Why did Testco’s operating margin (EBIT) go from 16.2% to 11.8% in the year to Mar 2026?');
});
test('years with a gap between them are not compared', () => {
  assert.equal(lastTwoYears([point('roe', '2026-03-31', 1), point('roe', '2024-03-31', 9)]), null);
  assert.equal(lastTwoYears([point('roe', '2026-03-31', null), point('roe', '2025-03-31', 9)]), null);
});
test('labels are lower-cased only when they are words', () => {
  assert.equal(inSentence('Receivable days'), 'receivable days');
  assert.equal(inSentence('ROCE'), 'ROCE');
  assert.equal(inSentence('P/E'), 'P/E');
  assert.equal(inSentence('Beneish M-Score'), 'Beneish M-Score');
});

const allowance = (quick: number, deep: number): AllowanceView => ({ quick: { remaining: quick, total: 15 }, deep: { remaining: deep, total: 0 }, resetsAt: '2026-12-31T18:30:00.000Z', planId: 'free', status: 'FREE', cancelAtPeriodEnd: false, theses: { used: 0, limit: 2 } });
test('the cost is stated before sending', () => {
  assert.equal(costText(allowance(14, 1), 'quick'), 'Uses 1 of your 14 left');
  assert.equal(costText(allowance(4, 0), 'deep'), 'None left');
  assert.equal(canAfford(allowance(4, 0), 'deep'), false);
  assert.equal(exhaustedText(allowance(0, 1), 'quick'), 'You have no quick answers left. Your allowance resets on 1 Jan 2027. You can still ask for a full report.');
  // A trial memo is not renewed each month, so no reset date is promised.
  assert.equal(exhaustedText(allowance(0, 0), 'deep'), 'You have no full reports left.');
});

const idle: AskState = { items: [], running: null, failed: null, conversationId: null };
const input = { question: 'Q?', depth: 'quick', instrumentIds: [], includePortfolio: false } as const;
test('a run moves from question to steps to answer, and repeats add no step', () => {
  let s = reduceAsk(idle, { type: 'ask', input: { ...input, instrumentIds: [] }, key: 'k', conversationId: 'c' });
  s = reduceAsk(s, { type: 'event', key: 'k', event: { type: 'started', runId: 'r', conversationId: 'c' } });
  for (const label of ['Reading', 'Reading', 'Checking']) s = reduceAsk(s, { type: 'event', key: 'k', event: { type: 'progress', stage: 'reading', label } });
  assert.deepEqual(s.running?.steps, ['Reading', 'Checking']);
  s = reduceAsk(s, { type: 'event', key: 'k', event: { type: 'done', runId: 'r', message } });
  assert.equal(s.running, null);
  assert.equal(s.conversationId, 'c');
  assert.deepEqual(s.items.map((i) => i.content.type), ['question', 'answer']);
});
test('a failure keeps the question so it can be sent again, and late events change nothing', () => {
  const asked = reduceAsk(idle, { type: 'ask', input: { ...input, instrumentIds: [] }, key: 'k', conversationId: 'c' });
  const failed = reduceAsk(asked, { type: 'event', key: 'k', event: { type: 'error', code: 'UNAVAILABLE', message: 'm' } });
  assert.equal(failed.failed?.input.question, 'Q?');
  assert.equal(reduceAsk(failed, { type: 'event', key: 'k', event: { type: 'done', runId: 'r', message } }), failed);
});

test('a question shows its guide, and asking it again after a failure shows it once', () => {
  const ask = (lensSlug?: string, guide?: string) => ({ type: 'ask', input: { ...input, instrumentIds: [] as string[], ...(lensSlug ? { lensSlug } : {}) }, key: lensSlug ?? 'k2', conversationId: 'c', guide }) as const;
  const asked = reduceAsk(idle, ask('cash', 'Cash first'));
  assert.deepEqual(asked.items[0].content, { type: 'question', text: 'Q?', depth: 'quick', guide: 'Cash first' });
  const failed = reduceAsk(asked, { type: 'event', key: 'cash', event: { type: 'error', code: 'CONFLICT', message: 'm' } });
  assert.equal(retiredGuide(failed.failed), 'cash');
  assert.equal(retiredGuide({ input: failed.failed!.input, problem: { code: 'UNAVAILABLE', message: 'm' } }), undefined);
  assert.deepEqual(reduceAsk(failed, ask()).items.map((i) => i.content), [{ type: 'question', text: 'Q?', depth: 'quick' }]);
});

test('facts are laid out by measure and period, and nothing is lost', () => {
  const cite = (id: string, label: string): Citation => ({ ...fact(id), label } as Citation);
  const quote: Citation = { type: 'passage', id: 'p1', filingId: 'f', filingTitle: 'Annual report', page: 3, section: null, quote: 'full text', provenance };
  const block = (id: string, text = 't') => ({ text, citationIds: [id] });
  const [s] = arrangeFacts({ sections: [{ title: 'Reported figures: Testco Inc.', blocks: [block('a'), block('b'), block('c'), block('p1', 'Annual report: "We said: "yes"."')] }] },
    [cite('a', 'Testco Inc.: Revenue, year to 31 March 2026'), cite('b', 'Testco Inc.: Revenue, year to 31 March 2025'), cite('c', 'Share of holdings'), quote]);
  assert.deepEqual(s.periods, ['Year to 31 March 2026', 'Year to 31 March 2025']);
  assert.deepEqual(s.rows.map((r) => [r.measure, Object.keys(r.cells).length]), [['Revenue', 2]]);
  assert.equal(s.passages[0].quote, 'We said: "yes".');
  assert.equal(s.other.length, 1);
});
test('stopping shows at once, and the server\u2019s word replaces the note even after another question', () => {
  let s = reduceAsk(idle, { type: 'ask', input: { ...input, instrumentIds: [] }, key: 'k', conversationId: 'c' });
  s = reduceAsk(s, { type: 'stopped' });
  assert.equal(s.running, null);
  assert.deepEqual(s.items.at(-1)?.content, STOPPED_NOTE);
  s = reduceAsk(s, { type: 'ask', input: { ...input, instrumentIds: [] }, key: 'k2', conversationId: 'c' });
  assert.equal(reduceAsk(s, { type: 'event', key: 'k', event: { type: 'done', runId: 'r', message } }), s);
  s = reduceAsk(s, { type: 'settled', key: 'k', runId: 'r', message });
  assert.deepEqual(s.items.map((i) => i.content.type), ['question', 'answer', 'question']);
  assert.equal(s.running?.key, 'k2');
});
test('a saved answer opens the words it shows, whatever part was stored with it', () => {
  const stored: Citation = { type: 'passage', id: 'p1', filingId: 'f', filingTitle: 'Report', page: null, section: null, quote: 'Following any interruption to its business.', provenance };
  const [c] = alignQuotes({ sections: [{ title: 'From the filings', blocks: [{ text: 'Report: "An industrial accident could occur."', citationIds: ['p1'] }] }] }, [stored]);
  assert.ok(c.type === 'passage' && c.quote === 'An industrial accident could occur.');
});

test('figures wait behind one line when the board shows them, words from filings do not', () => {
  const fact = { type: 'fact', id: 'f1' } as unknown as Citation, passage = { type: 'passage', id: 'p1' } as unknown as Citation;
  const block = (text: string, ...citationIds: string[]) => ({ text, citationIds });
  const { figures, words } = splitFacts({ sections: [{ title: 'A', blocks: [block('sales', 'f1'), block('quote', 'p1')] }, { title: 'B', blocks: [block('plain')] }] }, [fact, passage]);
  assert.deepEqual(figures, [{ title: 'A', blocks: [block('sales', 'f1')] }]);
  assert.deepEqual(words, [{ title: 'A', blocks: [block('quote', 'p1')] }, { title: 'B', blocks: [block('plain')] }]);
  // What our own words are about stays with them.
  const told = [{ title: 'C', blocks: [block('These figures say more.')] }, { title: 'D', blocks: [block('owed', 'f1')] }];
  assert.deepEqual(splitFacts({ sections: told }, [fact, passage]), { figures: [], words: told });
});
test('starting a plan marks it, asks nothing new, and gives it back when it could not start', () => {
  const plan = { type: 'plan' as const, planId: 'p', status: 'WAITING' as const, expiresAt: '2099-01-01T00:00:00Z', plan: { steps: ['One step'], companies: [], sections: [] } };
  const start = { items: [{ key: 'a', runId: 'p', content: plan }], conversationId: 'c', running: null, failed: null };
  const input = { question: 'Why?', depth: 'deep' as const, instrumentIds: [], includePortfolio: false, plan: { id: 'p', steps: ['Mine'] } };
  const going = reduceAsk(start, { type: 'ask', input, key: 'k', conversationId: 'c' });
  assert.equal(going.items.length, 1);
  assert.deepEqual(going.items[0].content, { ...plan, status: 'APPROVED', plan: { ...plan.plan, steps: ['Mine'] } });
  const back = reduceAsk(going, { type: 'fail', problem: { code: 'ALLOWANCE_EXHAUSTED', message: 'None left.' } });
  assert.deepEqual([back.running, back.items[0].content], [null, { ...plan, plan: { ...plan.plan, steps: ['Mine'] } }]);
});

test('our own notes stand apart from what is missing', () => {
  const MERGED = 'HDFC Bank: not like for like: a merger.';
  const stored = { ...message, answer: { ...message.answer, gaps: [WHAT_IF_NOTE, LENDER_NOTE, MERGED, 'Not in the sources we have: capex.'] } };
  assert.deepEqual(splitGaps(stored), { reframeNote: null, reason: null, notes: [WHAT_IF_NOTE, LENDER_NOTE, MERGED], gaps: ['Not in the sources we have: capex.'] });
  assert.match(answerToText(stored), /Borrowings are\.\nHDFC Bank: not like for like: a merger\.\n\nWhat we could not find\n- Not in the sources we have: capex\./);
});

test('the answer of a full report belongs to its question, past the plan between them', () => {
  type Content = AskState['items'][number]['content'];
  const plan: Content = { type: 'plan', planId: 'p', plan: { steps: ['Look up ROCE'], companies: [], sections: [] }, status: 'APPROVED', expiresAt: '2027-01-01T00:00:00.000Z' };
  const answer: Content = { type: 'error', message: 'x', charged: false }, item = (content: Content, i: number) => ({ key: String(i), runId: null, content });
  const contents: Content[] = [{ type: 'question', text: 'Healthy?', depth: 'deep' }, plan, answer, answer], items = contents.map(item);
  assert.equal(questionOf(items, 2)?.depth, 'deep');
  assert.equal(questionOf(items, 3), undefined);
});
