import { z } from 'zod';

/*
 * What models cost and what their providers promise, from the gateway's public list. No key is sent. The list itself shows the
 * cheapest provider of a model, and a call may go to a dearer one, so the page of each model is read too and the dearest counts.
 */
const LIST = 'https://ai-gateway.vercel.sh/v1/models';
const tier = z.object({ cost: z.string(), min: z.number() });
const listSchema = z.object({ data: z.array(z.object({ id: z.string(), type: z.string(), tags: z.array(z.string()).default([]), description: z.string().default(''), pricing: z.object({ input: z.string().optional(), output: z.string().optional() }).nullish() })) });
const pageSchema = z.object({ data: z.object({ endpoints: z.array(z.object({
  provider_name: z.string(), headquarters_country: z.string().nullish(), has_no_training: z.boolean().nullish(), tags: z.array(z.string()).default([]),
  pricing: z.object({ prompt: z.string(), completion: z.string(), prompt_tiers: z.array(tier).optional(), completion_tiers: z.array(tier).optional() }),
})) }) });

/** US dollars per token, each from this many tokens of input on. */
interface Rate { min: number; usd: number }
interface Terms { input: Rate[]; output: Rate[] }
export interface Listed {
  id: string; /** The list has a price for it. If not, it counts as the dearest model of all. */ priced: boolean; free: boolean; tools: boolean; structured: boolean;
  /** At least one provider promises not to train on what we send. Null when the list does not say. */ noTraining: boolean | null;
  providers: string[]; description: string; terms: Terms[];
}
export interface PriceList { models: ReadonlyMap<string, Listed>; cost(id: string, inputTokens: number, outputTokens: number): number }

const flat = (price: string): Rate[] => [{ min: 0, usd: Number(price) }];
const rates = (price: string, tiers: z.infer<typeof tier>[] | undefined) => (tiers?.length ? tiers.map((t) => ({ min: t.min, usd: Number(t.cost) })) : flat(price));
const sound = (t: Terms) => [...t.input, ...t.output].every((r) => Number.isFinite(r.usd) && r.usd >= 0);
const at = (list: readonly Rate[], tokens: number) => Math.max(...list.filter((r) => r.min <= tokens || r.min === 0).map((r) => r.usd));

type Fetch = (url: string) => Promise<unknown>;
const getJson: Fetch = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(`${url} answered ${r.status}`); return r.json(); };

export async function readPrices(ids: readonly string[], get: Fetch = getJson): Promise<PriceList> {
  const { data } = listSchema.parse(await get(LIST)), chat = data.filter((m) => m.type === 'language');
  const listed = chat.flatMap((m) => (m.pricing?.input && m.pricing.output ? [{ input: flat(m.pricing.input), output: flat(m.pricing.output) }] : [])).filter(sound);
  if (!listed.length) throw new Error('The price list has no prices.');
  const dearest: Terms = { input: flat(String(Math.max(...listed.map((t) => t.input[0].usd)))), output: flat(String(Math.max(...listed.map((t) => t.output[0].usd)))) };
  const models = new Map(await Promise.all([...new Set(ids)].map(async (id): Promise<[string, Listed]> => {
    const row = chat.find((m) => m.id === id);
    const page = row ? pageSchema.safeParse(await get(`${LIST}/${id}/endpoints`).catch(() => null)) : null, endpoints = page?.success ? page.data.data.endpoints : [];
    const terms = endpoints.map((e) => ({ input: rates(e.pricing.prompt, e.pricing.prompt_tiers), output: rates(e.pricing.completion, e.pricing.completion_tiers) }));
    const priced = terms.length > 0 && terms.every(sound), can = (tag: string) => Boolean(row?.tags.includes(tag));
    return [id, {
      id, priced, free: priced && terms.every((t) => [...t.input, ...t.output].every((r) => r.usd === 0)), tools: can('tool-use'), structured: can('structured-output'),
      noTraining: endpoints.length ? endpoints.some((e) => e.has_no_training === true) : null, providers: endpoints.map((e) => `${e.provider_name}${e.headquarters_country ? ` (${e.headquarters_country})` : ''}`),
      description: row?.description ?? '', terms: priced ? terms : [dearest],
    }];
  })));
  const cost = (id: string, inputTokens: number, outputTokens: number) => Math.ceil(Math.max(...(models.get(id)?.terms ?? [dearest]).map((t) => inputTokens * at(t.input, inputTokens) + outputTokens * at(t.output, inputTokens))) * 1e6);
  return { models, cost };
}
