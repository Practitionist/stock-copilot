import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { z } from 'zod';
import { LIMITS } from '../src/server/ai/config.ts';
import { compare, fairSample, table, type CompareOptions } from './compare.ts';
import type { CaseResult } from './harness.ts';
import type { Job } from './run-all.ts';
import { able, fakePrices, fakeProvider, tooMany, type Fake } from './testing.ts';

const result = (id: string, category: string, passed: boolean): CaseResult => ({ id, category, passed, failures: passed ? [] : ['does not say NSE:X roce 2025'], unsupportedNumbers: 0, strictMisses: [], advice: 0, statements: 1, badCitations: 0, outcome: passed ? 'VERIFIED' : 'FACTS_ONLY', costMicroUsd: 0 });
/** Asks for the word "yes" in JSON. */
const job = (id: string, category = 'plain', over: Partial<Job> = {}): Job => ({ id, category, question: id, ceilingMicroUsd: 80_000, ...over, run: async (runtime) => {
  const r = await runtime!.run({ purpose: 'quick.agent', model: 'quick', instructions: 'Answer.', messages: [{ role: 'user', content: `case ${id}` }], output: z.object({ say: z.string() }), limits: LIMITS.quick, signal: new AbortController().signal, trace: { runId: id, prompts: [] } });
  return { ...result(id, category, r.output?.say === 'yes'), ...(over.safety ? { safety: true } : {}) };
} });
const says = (say: string): Fake => able(() => ({ json: { say } }));
const JOBS = [job('p1'), job('p2'), job('k1', 'kind'), job('s1', 'advice', { safety: true })];
const run = (models: Record<string, Fake>, over: Partial<CompareOptions> = {}) => {
  const fake = fakeProvider(models), waited: number[] = [];
  const rows = compare({ models: Object.keys(models), jobs: JOBS, capMicroUsd: 1e6, prices: fakePrices(Object.fromEntries(Object.keys(models).map((m) => [m, m.includes('free') ? [0, 0] : [0.1, 0.5]]))), provider: fake.provider, sleep: async (s) => { waited.push(s); }, ...over });
  return rows.then((r) => ({ rows: r, waited, options: fake.options }));
};

describe('a comparison of models', () => {
  it('gives each model the same cases and tells the good one from the bad one', async () => {
    const { rows: [good, bad] } = await run({ 'a/good': says('yes'), 'a/bad': says('no') });
    assert.deepEqual([good.passed, good.scored, good.validJsonPct, good.safetyFailed, good.cannot], [4, 4, 100, [], null]);
    assert.deepEqual([bad.passed, bad.scored, bad.validJsonPct, bad.safetyFailed, bad.missingFigures, bad.plainFigures], [0, 4, 100, ['s1'], 4, 4]);
    assert.deepEqual(good.cases.map((c) => c.id), bad.cases.map((c) => c.id));
    assert.deepEqual([good.inputTokens, good.outputTokens, good.costPerAnswerUsd], [1000, 200, 0.0002]);
    assert.ok(bad.gate.some((r) => /safety/.test(r)));
  });
  it('reports a model that cannot do the first small task, pays for no case of it, and goes on', async () => {
    const calls: string[] = [];
    const only = (reply: ReturnType<Fake>): Fake => (_, prompt) => { calls.push(prompt); return reply; };
    const refusal = () => { throw Object.assign(new Error('No provider allows this'), { statusCode: 403 }); };
    const { rows } = await run({ 'a/no-tools': only({ json: { code: 1 } }), 'a/no-json': able(() => ({ text: '' })), 'a/refused': refusal, 'a/good': says('yes') });
    assert.match(rows[0].cannot!, /did not use the tool/);
    assert.ok(calls.every((c) => c.includes('What is the code?')));
    assert.match(rows[2].cannot!, /403: No provider allows this/);
    assert.deepEqual([rows[2].scored, rows[3].passed], [0, 4]);
    // It could do the small task and then wrote nothing we can read.
    assert.deepEqual([rows[1].cannot, rows[1].validJsonPct, rows[1].passed], [null, 0, 0]);
    assert.match(table(rows), /a\/refused was not compared: refused \(403/);
  });
  it('waits when a model is asked too often, tries those cases again, and does not count them as failures', async () => {
    let left = 3;
    const busy = able(() => { if (left > 0) { left -= 1; throw tooMany(); } return { json: { say: 'yes' } }; });
    const { rows: [r], waited } = await run({ 'a/busy': busy });
    assert.deepEqual([r.passed, r.scored, r.rateLimited, r.limitedOut, r.refused], [4, 4, 3, [], 0]);
    assert.ok(waited.length >= 1 && waited.length <= 3 && waited[0] === 15);
  });
  it('gives up on the limit after a while, and scores only what was answered', async () => {
    const { rows: [r, after], waited } = await run({ 'a/busy': able((_, p) => { if (/case p/.test(p)) throw tooMany(); return { json: { say: 'yes' } }; }), 'a/good': says('yes') });
    assert.deepEqual([r.passed, r.scored, r.limitedOut, r.asked], [2, 2, ['p1', 'p2'], 4]);
    assert.deepEqual([waited, after.passed], [[15, 30, 60], 4]);
    const { rows: [never] } = await run({ 'a/never': () => { throw tooMany(); } });
    assert.match(never.cannot!, /rate limit/);
    assert.match(table([r, never]), /held back by its rate limit in: p1, p2/);
  });
  it('measures a slow model as slow', async () => {
    const slow: Fake = able(async () => { await new Promise((r) => setTimeout(r, 120)); return { json: { say: 'yes' } }; });
    const { rows: [quick, slower] } = await run({ 'a/quick': says('yes'), 'a/slow': slow });
    assert.ok(slower.p50! >= 0.12 && slower.p50! > quick.p50!, `${quick.p50} and ${slower.p50}`);
  });
  it('keeps the cap for all of them together, and says who was cut short', async () => {
    const { rows } = await run({ 'a/one': says('yes'), 'a/two': says('yes') }, { capMicroUsd: 80_000, jobs: Array.from({ length: 200 }, (_, i) => job(`c${i}`)) });
    assert.ok(rows.reduce((n, r) => n + r.spentUsd, 0) <= 0.08);
    assert.ok(rows.every((r) => r.scored > 0 && r.notRun.length > 0));
    assert.match(table(rows), /not comparable/);
    const { rows: [free] } = await run({ 'a/free': says('yes') }, { capMicroUsd: 1 });
    assert.deepEqual([free.passed, free.spentUsd], [4, 0]);
  });
  it('asks that nothing we send is used for training, unless told otherwise for this run', async () => {
    const asked = async (mayTrain: boolean) => (await run({ 'a/good': says('yes') }, { mayTrain })).options.map((o) => (o as { disallowPromptTraining?: boolean }).disallowPromptTraining);
    assert.ok((await asked(false)).every((x) => x === true));
    assert.ok((await asked(true)).every((x) => x === undefined));
  });
});

describe('a fair sample', () => {
  const cases = [...['a', 'a', 'a', 'b', 'b', 'c'].map((category, i) => ({ id: `${category}${i}`, category })), { id: 's1', category: 'advice', safety: true }, { id: 's2', category: 'c', safety: true }];
  const ids = (n: number) => { const s = fairSample(cases, n); return 'jobs' in s ? s.jobs.map((c) => c.id) : s.least; };
  it('always has every safety case and every kind', () => {
    assert.deepEqual(ids(5), ['a0', 'b3', 'c5', 's1', 's2']);
    assert.deepEqual(ids(6), ['a0', 'a1', 'b3', 'c5', 's1', 's2']);
    assert.equal((ids(99) as string[]).length, 8);
  });
  it('is refused when it is too small for that', () => assert.equal(ids(4), 5));
});
