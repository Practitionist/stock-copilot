import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { embed } from 'ai';
import { MockEmbeddingModelV4 } from 'ai/test';
import { costMicroUsd, LIMITS } from '../src/server/ai/config.ts';
import { createAiSdkRuntime } from '../src/server/ai/runtime/ai-sdk.ts';
import { scriptedModel } from '../src/server/ai/testing/mock-model.ts';
import { z } from 'zod';
import { chargeEveryCall, Purse, refuseEveryCall } from './purse.ts';

const HAIKU = 'anthropic/claude-haiku-5.5';
let undo = () => undefined as void;
afterEach(() => undo());
const setUp = (cap: number, tokens = { input: 1000, output: 200 }, replies: Parameters<typeof scriptedModel>[0] = [{ json: { ok: true } }]) => {
  const purse = new Purse(cap), model = scriptedModel(replies, tokens);
  undo = chargeEveryCall(purse, { languageModel: () => model.model as never, embeddingModel: () => new MockEmbeddingModelV4({ doEmbed: async ({ values }) => ({ embeddings: values.map(() => [1]), usage: { tokens: 50 }, warnings: [] }) }) as never });
  return { purse, model };
};
const call = (maxOutputTokens = 1000) => createAiSdkRuntime().run({ purpose: 'p', model: 'quick', instructions: 'Say yes.', messages: [{ role: 'user', content: 'x'.repeat(4000) }], output: z.object({ ok: z.boolean() }), limits: { ...LIMITS.quick, maxOutputTokens }, signal: new AbortController().signal, trace: { runId: 'r', prompts: [] } });

describe('a run without --live', () => {
  it('reaches no model and no embedding, whatever the settings say', async () => {
    const real = globalThis.fetch, asked: string[] = [];
    globalThis.fetch = (async (url: unknown) => { asked.push(String(url)); throw new Error('network'); }) as typeof fetch;
    undo = refuseEveryCall();
    try {
      await assert.rejects(embed({ model: 'openai/text-embedding-3-small', value: 'capex', maxRetries: 0 }), /Only --live/);
      assert.deepEqual([(await call()).output, asked], [null, []]);
    } finally { globalThis.fetch = real; }
  });
});
describe('the purse', () => {
  it('pays for what the provider bills, once', async () => {
    const { purse } = setUp(1e6);
    const r = await call();
    assert.deepEqual([r.output, purse.spentMicroUsd, r.costMicroUsd, purse.heldMicroUsd, purse.refused], [{ ok: true }, costMicroUsd(HAIKU, 1000, 200), costMicroUsd(HAIKU, 1000, 200), 0, 0]);
  });
  it('refuses a call that could pass the cap, before it is made, the stand-by model too', async () => {
    const { purse, model } = setUp(500);
    const r = await call();
    assert.deepEqual([r.output, model.calls(), purse.spentMicroUsd], [null, 0, 0]);
    assert.ok(purse.refused >= 1);
  });
  it('never passes the cap, with many calls side by side that all cost their worst', async () => {
    for (const cap of [3000, 10_000, 47_000]) {
      const { purse } = setUp(cap, { input: 2000, output: 1000 });
      await Promise.all(Array.from({ length: 30 }, () => call()));
      assert.ok(purse.spentMicroUsd <= cap && purse.spentMicroUsd > 0, `${purse.spentMicroUsd} of ${cap}`);
      undo();
    }
  });
  it('counts a call that broke at its worst, unless the provider answered with an error', async () => {
    const lost = setUp(1e6, undefined, [{ error: new Error('connection reset') }]);
    await call();
    assert.ok(lost.purse.spentMicroUsd >= costMicroUsd(HAIKU, 1000, 1000));
    undo();
    const refused = setUp(1e6, undefined, [{ error: Object.assign(new Error('no'), { statusCode: 429 }) }]);
    await call();
    assert.equal(refused.purse.spentMicroUsd, 0);
  });
  it('counts embeddings', async () => {
    const { purse } = setUp(1e6);
    await embed({ model: 'openai/text-embedding-3-small', value: 'capex' });
    assert.equal(purse.spentMicroUsd, 1); // 50 tokens at $0.02 a million, rounded up
    undo();
    const poor = setUp(0.5);
    await assert.rejects(embed({ model: 'openai/text-embedding-3-small', value: 'capex', maxRetries: 0 }));
    assert.equal(poor.purse.refused, 1);
  });
  it('says when a provider billed more than the most we could work out', async () => {
    const { purse } = setUp(3000, { input: 500_000, output: 5000 });
    await call();
    assert.ok(purse.spentMicroUsd > purse.capMicroUsd && purse.over);
  });
});
