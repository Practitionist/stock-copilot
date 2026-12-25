import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readPrices } from './prices.ts';

const endpoint = (prompt: string, completion: string, over: object = {}) => ({ provider_name: 'one', has_no_training: true, tags: [], pricing: { prompt, completion }, ...over });
const LIST = { data: [
  { id: 'a/cheap', type: 'language', tags: ['tool-use', 'structured-output'], pricing: { input: '0.0000001', output: '0.0000004' } }, { id: 'a/free', type: 'language', tags: ['tool-use'], pricing: { input: '0', output: '0' } },
  { id: 'a/tiers', type: 'language', pricing: { input: '0.0000001', output: '0.0000005' } }, { id: 'a/lost', type: 'language', pricing: null }, { id: 'a/dear', type: 'language', pricing: { input: '0.00003', output: '0.00018' } }, { id: 'a/draws', type: 'image', pricing: { input: '9', output: '9' } },
] };
const PAGES: Record<string, unknown> = {
  'a/cheap': { data: { endpoints: [endpoint('0.0000001', '0.0000004'), endpoint('0.0000004', '0.0000012', { provider_name: 'two', headquarters_country: 'US' })] } },
  'a/free': { data: { endpoints: [endpoint('0', '0', { has_no_training: false })] } },
  'a/tiers': { data: { endpoints: [endpoint('0.0000001', '0.0000005', { pricing: { prompt: '0.0000001', completion: '0.0000005', prompt_tiers: [{ cost: '0.0000001', min: 0 }, { cost: '0.0000005', min: 100001 }], completion_tiers: [{ cost: '0.0000005', min: 0 }, { cost: '0.0000025', min: 100001 }] } })] } },
};
const get = async (url: string) => { const id = /models\/(.+)\/endpoints$/.exec(url)?.[1]; if (!id) return LIST; if (!(id in PAGES)) throw new Error('404'); return PAGES[id]; };

describe('the price list', () => {
  it('counts the dearest provider a call can go to, and long questions at their own price', async () => {
    const { cost } = await readPrices(['a/cheap', 'a/tiers'], get);
    assert.equal(cost('a/cheap', 1e6, 1e6), 1_600_000);
    assert.equal(cost('a/tiers', 100_000, 1000), 10_500);
    assert.equal(cost('a/tiers', 200_000, 1000), 102_500);
  });
  it('counts a model without a price, or one it never heard of, as the dearest chat model of all', async () => {
    const { cost, models } = await readPrices(['a/lost', 'x/unknown'], get);
    for (const id of ['a/lost', 'x/unknown', 'y/not-asked']) assert.equal(cost(id, 1e6, 1e6), 210_000_000, id);
    assert.deepEqual([models.get('a/lost')!.priced, models.get('a/lost')!.free], [false, false]);
  });
  it('knows a free model, and that its provider may train on what we send', async () => {
    const { cost, models } = await readPrices(['a/free', 'a/cheap'], get);
    assert.deepEqual([cost('a/free', 1e9, 1e9), models.get('a/free')!.free, models.get('a/free')!.noTraining, models.get('a/free')!.structured], [0, true, false, false]);
    assert.deepEqual([models.get('a/cheap')!.noTraining, models.get('a/cheap')!.providers], [true, ['one', 'two (US)']]);
  });
  it('says so when it cannot be read', async () => { await assert.rejects(readPrices(['a/free'], async () => ({}))); });
});
