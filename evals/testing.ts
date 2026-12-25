import { MockEmbeddingModelV4 } from 'ai/test';
import { scriptedModel, type Reply } from '../src/server/ai/testing/mock-model.ts';
import type { PriceList } from './prices.ts';
import type { Provider } from './purse.ts';

/* Stand-ins for a gateway with several models, to prove a comparison without paying for one. */
export type Fake = (call: number, prompt: string) => Reply | Promise<Reply>;
const probed = (prompt: string): Reply | null => (!prompt.includes('What is the code?') ? null : prompt.includes('"role":"tool"') ? { json: { code: 4183 } } : { tools: [{ name: 'getCode', input: { name: 'x' } }] });
/** Passes the small task that comes first, unless `probe` says otherwise. */
export const able = (fake: Fake): Fake => (call, prompt) => probed(prompt) ?? fake(call, prompt);
/** What the gateway answers when a model gets too many questions. Not to be tried again at once, so that a test does not wait. */
export const tooMany = () => Object.assign(new Error('Too many requests'), { statusCode: 429 });

export function fakeProvider(models: Record<string, Fake>, tokens = { input: 1000, output: 200 }) {
  const options: unknown[] = [];
  const provider = {
    languageModel(id: string) {
      const fake = models[id];
      if (!fake) throw new Error(`no such model: ${id}`);
      const { model } = scriptedModel([{ text: '' }], tokens);
      let call = 0;
      return Object.assign(model, { doGenerate: async (o: Parameters<typeof model.doGenerate>[0]) => {
        options.push(o.providerOptions?.gateway);
        const reply = await fake(call++, JSON.stringify(o.prompt));
        return scriptedModel([reply], tokens).model.doGenerate(o);
      } });
    },
    embeddingModel: () => new MockEmbeddingModelV4({ doEmbed: async ({ values }) => ({ embeddings: values.map(() => [1]), usage: { tokens: 1 }, warnings: [] }) }),
  } as unknown as Provider;
  return { provider, /** What each call asked of the gateway. */ options };
}
/** US dollars per million tokens in and out. */
export function fakePrices(of: Record<string, [number, number]>): PriceList {
  const cost = (id: string, i: number, o: number) => Math.ceil(i * of[id][0] + o * of[id][1]);
  return { cost, models: new Map(Object.entries(of).map(([id, [i, o]]) => [id, { id, priced: true, free: i + o === 0, tools: true, structured: true, noTraining: i + o > 0, providers: ['test'], description: '', terms: [] }])) };
}
