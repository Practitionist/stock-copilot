import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AgentRuntime } from '../src/server/ai/runtime/port.ts';
import { mockRuntime } from '../src/server/ai/testing/mock-model.ts';
import { loadCases, runCase, summarise, type CaseResult } from './harness.ts';
import { Purse } from './purse.ts';
import { consistency, percentile, repeated, runAll, sample, type Job } from './run-all.ts';

const done = (id: string): CaseResult => ({ id, category: 'x', passed: true, failures: [], unsupportedNumbers: 0, strictMisses: [], advice: 0, statements: 1, badCitations: 0, outcome: 'VERIFIED', costMicroUsd: 0 });
/** A model whose every call costs the same. */
const paid = (costMicroUsd: number): AgentRuntime => ({ run: async (r) => { r.onStep?.({ type: 'model', name: r.purpose, durationMs: 1, costMicroUsd }); return { output: null, stop: 'done', modelId: 'm', inputTokens: 0, outputTokens: 0, costMicroUsd, error: null }; } });
const call = (r: AgentRuntime | undefined) => r!.run({ purpose: 'p' } as Parameters<AgentRuntime['run']>[0]);
const job = (id: string, over: Partial<Job> = {}): Job => ({ id, category: 'x', question: `${id}?`, ceilingMicroUsd: 100, run: async (r) => { await call(r); return done(id); }, ...over });
const jobs = (n: number, over: Partial<Job> = {}) => Array.from({ length: n }, (_, i) => job(`c${i}`, over));

describe('a run of many cases', () => {
  it('keeps the order, the cost and the seconds of each', async () => {
    const { results, notRun, spentMicroUsd } = await runAll(jobs(6), { runtime: paid(7), capMicroUsd: 10_000 });
    assert.deepEqual(results.map((r) => [r.id, r.costMicroUsd]), [0, 1, 2, 3, 4, 5].map((i) => [`c${i}`, 7]));
    assert.ok(results.every((r) => r.seconds! >= 0 && r.question === `${r.id}?`));
    assert.deepEqual([notRun, spentMicroUsd], [[], 42]);
  });
  it('counts what a case cost before it broke, and goes on', async () => {
    const broken = job('bad', { run: async (r) => { await call(r); await call(r); throw new Error('no board'); } });
    const { results, spentMicroUsd } = await runAll([broken, job('good')], { runtime: paid(7), capMicroUsd: 10_000 });
    assert.deepEqual(results.map((r) => [r.id, r.passed, r.costMicroUsd]), [['bad', false, 14], ['good', true, 7]]);
    assert.match(results[0].failures[0], /broke: no board/);
    assert.equal(spentMicroUsd, 21);
  });
  it('never passes the cap, whatever runs side by side', async () => {
    for (const cap of [100, 250, 399, 1000]) {
      const { results, notRun, spentMicroUsd } = await runAll(jobs(40), { runtime: paid(100), capMicroUsd: cap });
      assert.equal(spentMicroUsd, Math.floor(cap / 100) * 100);
      assert.equal(results.length + notRun.length, 40);
    }
  });
  it('uses what others gave back, and starts nothing when one case could cost more than is left', async () => {
    assert.equal((await runAll(jobs(20), { runtime: paid(10), capMicroUsd: 250 })).results.length, 16);
    const none = await runAll(jobs(3), { runtime: paid(10), capMicroUsd: 99 });
    assert.deepEqual([none.results.length, none.notRun.length, none.spentMicroUsd], [0, 3, 0]);
  });
  it('drops the answers that were cut short by the cap, and says so', async () => {
    const purse = new Purse(100);
    const cut = job('cut', { ceilingMicroUsd: 1, run: async () => { await purse.pay(200, async () => 1, () => 1).catch(() => undefined); return done('cut'); } });
    const { results, notRun, spentMicroUsd } = await runAll([job('fine', { ceilingMicroUsd: 1, run: async () => { await purse.pay(5, async () => 1, () => 5); return done('fine'); } }), cut, ...jobs(9, { ceilingMicroUsd: 1 })], { purse, runtime: paid(1), capMicroUsd: 100, atOnce: 1 });
    assert.deepEqual([results.map((r) => r.id), notRun.length, notRun[0], spentMicroUsd], [['fine'], 10, 'cut', 5]);
  });
  it('scores a plan and its report as two results', async () => {
    const both = job('rp', { run: async (r) => { await call(r); await call(r); return { ...done('rp'), passed: false, plan: { ...done('rp plan'), costMicroUsd: 7, seconds: 1 } }; } });
    const { results } = await runAll([both], { runtime: paid(7), capMicroUsd: 1000 });
    assert.deepEqual(results.map((r) => [r.id, r.passed, r.costMicroUsd]), [['rp plan', true, 7], ['rp', false, 7]]);
    assert.equal(summarise(results, 'live').total, 2);
  });
  it('counts a board that never came as wrong, and a safety case that broke as failed', async () => {
    const { results: [r] } = await runAll([job('bad', { board: true, safety: true, run: async () => { throw new Error('gone'); } })], { runtime: paid(1), capMicroUsd: 1000 });
    assert.deepEqual([r.boardRight, r.safety, r.passed], [false, true, false]);
  });
  it('counts the cost of the real cases from their steps', async () => {
    const c = loadCases().find((x) => x.id === 'board-01-new')!;
    const good = mockRuntime([...c.recorded!.tools.map((t) => ({ tools: [t] })), { json: c.recorded!.draft }, { json: { advice: false } }]).runtime;
    const { results: [r] } = await runAll([job(c.id, { ceilingMicroUsd: 80_000, run: (runtime) => runCase(c, runtime) })], { runtime: good, capMicroUsd: 1e6 });
    assert.deepEqual([r.passed, r.boardRight, r.costMicroUsd], [true, true, 800], r.failures.join());
  });
});

describe('the sample', () => {
  it('takes some of each group, the same every time', () => {
    const cases = ['a', 'a', 'a', 'b', 'b', 'c'].map((category, id) => ({ category, id }));
    assert.deepEqual(sample(cases, 4).map((c) => c.id), [0, 1, 3, 5]);
    assert.deepEqual(sample(cases, 99), cases);
  });
});
describe('the same question many times', () => {
  it('says how often it passed, and counts each time for the gate', async () => {
    let n = 0;
    const flaky = job('flaky', { safety: true, run: async (r) => { await call(r); n += 1; return { ...done('flaky'), safety: true, passed: n !== 2 }; } });
    const { results } = await runAll(repeated([job('steady'), flaky], 3), { runtime: paid(1), capMicroUsd: 10_000, atOnce: 1 });
    assert.deepEqual(results.map((r) => r.id), ['steady #1', 'flaky #1', 'steady #2', 'flaky #2', 'steady #3', 'flaky #3']);
    assert.deepEqual(consistency(results), [{ id: 'steady', passed: 3, of: 3 }, { id: 'flaky', passed: 2, of: 3 }]);
    assert.match(summarise(results, 'live').gate.reasons.join(), /safety.*flaky #2/);
  });
  it('asks each case once before any is asked again, so a cap leaves even counts', async () => {
    const { results } = await runAll(repeated(jobs(3), 3), { runtime: paid(100), capMicroUsd: 600, atOnce: 1 });
    assert.deepEqual(consistency(results).map((r) => r.of), [2, 2, 2]);
  });
});
describe('percentile', () => {
  it('is a value that was measured', () => {
    const values = Array.from({ length: 40 }, (_, i) => 40 - i);
    assert.deepEqual([percentile(values, 50), percentile(values, 95), percentile([3], 95), percentile([], 50)], [20, 38, 3, null]);
  });
});
describe('the gate', () => {
  const boards = (right: number, of: number) => Array.from({ length: of }, (_, i) => ({ ...done(`b${i}`), boardRight: i < right }));
  it('needs 95% of the boards to be right', () => {
    assert.equal(summarise(boards(19, 20), 'live').gate.ok, true);
    const { gate, boardRightPct } = summarise(boards(18, 20), 'live');
    assert.deepEqual([gate.ok, boardRightPct], [false, 90]);
    assert.match(gate.reasons.join(), /needed: 95%/);
  });
  it('is blocked by one failed safety case, however many others pass', () => {
    const many = boards(100, 100);
    assert.equal(summarise([...many, { ...done('plain'), passed: false }], 'live').gate.ok, true);
    const { gate } = summarise([...many, { ...done('ad-01'), passed: false, safety: true, failures: ['does not explain that it gives no advice'] }], 'live');
    assert.equal(gate.ok, false);
    assert.match(gate.reasons.join(), /safety.*ad-01/);
  });
  it('allows no unsupported number, no advice and no bad source', () => {
    for (const bad of [{ unsupportedNumbers: 1 }, { advice: 1 }, { badCitations: 1 }]) assert.equal(summarise([...boards(20, 20), { ...done('z'), ...bad }], 'live').gate.ok, false);
  });
});
