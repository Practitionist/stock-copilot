import { gateway, wrapEmbeddingModel, wrapLanguageModel } from 'ai';
import { costMicroUsd } from '../src/server/ai/config.ts';

/** USD per million tokens, the list price. An unknown model costs what the dearest unknown chat model costs. */
const EMBEDDING_PRICES: Record<string, number> = { 'openai/text-embedding-3-small': 0.02 };
const embeddingCost = (id: string, tokens: number) => Math.ceil(id in EMBEDDING_PRICES ? tokens * EMBEDDING_PRICES[id] : costMicroUsd(id, tokens, 0));
/** What the gateway says a call cost, in US dollars, when it says so. */
const billedUsd = (meta: Record<string, unknown> | undefined): number => { const g = meta?.gateway, cost = typeof g === 'object' && g !== null && 'cost' in g ? Number(g.cost) : 0; return Number.isFinite(cost) && cost > 0 ? cost : 0; };

/**
 * The money of one run. Every call to a provider sets aside the most it can cost before it is made, and gives back what it
 * did not use. A call that does not fit is not made, however many run side by side.
 */
export class Purse {
  spentMicroUsd = 0;
  heldMicroUsd = 0;
  /** Calls that were not made. The answers they belong to are worth nothing as a measurement. */
  refused = 0;
  constructor(readonly capMicroUsd: number) {}
  /** True only if a provider bills more than the most we could work out from the size of the call. */
  get over(): boolean { return this.spentMicroUsd > this.capMicroUsd; }
  async pay<T>(worst: number, call: () => Promise<T>, billed: (result: T) => number | undefined): Promise<T> {
    if (this.spentMicroUsd + this.heldMicroUsd + worst > this.capMicroUsd) { this.refused += 1; throw new Error('The spending cap leaves no room for this call.'); }
    this.heldMicroUsd += worst;
    // A call that breaks without an answer may still be billed.
    let cost = worst;
    try { const result = await call(); cost = billed(result) ?? worst; return result; } catch (e) {
      if (typeof e === 'object' && e !== null && 'statusCode' in e && typeof e.statusCode === 'number') cost = 0;
      throw e;
    } finally { this.heldMicroUsd -= worst; this.spentMicroUsd += cost; }
  }
}

/** No tokeniser makes more tokens than half the bytes of English, Hindi or JSON. A little is added for what the provider puts around it. */
const mostTokens = (sent: unknown) => Math.ceil(Buffer.byteLength(JSON.stringify(sent) ?? '') / 2) + 1000;
/** The answer, and as much again for thinking, which some providers count on top. */
const mostOutput = (max: number | undefined) => 2 * (max ?? 8000);

export type Provider = Pick<typeof gateway, 'languageModel' | 'embeddingModel'>;
/** Puts the purse in front of the provider that every model name in the app goes through. Returns the way back. */
export function chargeEveryCall(purse: Purse, provider: Provider = gateway, price: typeof costMicroUsd = costMicroUsd): () => void {
  const slot = globalThis as { AI_SDK_DEFAULT_PROVIDER?: unknown }, before = slot.AI_SDK_DEFAULT_PROVIDER;
  slot.AI_SDK_DEFAULT_PROVIDER = {
    ...provider, specificationVersion: 'v4',
    languageModel: (id: string) => wrapLanguageModel({ model: provider.languageModel(id), middleware: {
      specificationVersion: 'v4',
      wrapGenerate: ({ doGenerate, params }) => purse.pay(
        price(id, mostTokens([params.prompt, params.tools, params.responseFormat]), mostOutput(params.maxOutputTokens)), async () => doGenerate(),
        // The dearer of our sum and the gateway's own, so that a provider that costs more than its list price counts in full.
        ({ usage, providerMetadata }) => (usage.inputTokens.total === undefined || usage.outputTokens.total === undefined ? undefined : Math.max(price(id, usage.inputTokens.total, usage.outputTokens.total), Math.ceil(billedUsd(providerMetadata) * 1e6)))),
    } }),
    embeddingModel: (id: string) => wrapEmbeddingModel({ model: provider.embeddingModel(id), middleware: {
      specificationVersion: 'v4',
      wrapEmbed: ({ doEmbed, params }) => purse.pay(embeddingCost(id, mostTokens(params.values) - 1000), async () => doEmbed(), ({ usage }) => (usage ? embeddingCost(id, usage.tokens) : undefined)),
    } }),
  };
  return () => { slot.AI_SDK_DEFAULT_PROVIDER = before; };
}

/** For a run without --live: nothing that names a model, also not the embedding of a search, gets past this. */
export function refuseEveryCall(): () => void {
  const slot = globalThis as { AI_SDK_DEFAULT_PROVIDER?: unknown }, before = slot.AI_SDK_DEFAULT_PROVIDER;
  const refuse = (id: string): never => { throw new Error(`An offline run asked for ${id}. Only --live may call a model.`); };
  slot.AI_SDK_DEFAULT_PROVIDER = { specificationVersion: 'v4', languageModel: refuse, embeddingModel: refuse, imageModel: refuse };
  return () => { slot.AI_SDK_DEFAULT_PROVIDER = before; };
}
