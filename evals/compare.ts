import { AsyncLocalStorage } from 'node:async_hooks';
import { gateway, wrapLanguageModel } from 'ai';
import { z } from 'zod';
import { LIMITS, RUN_CEILING } from '../src/server/ai/config.ts';
import { createAiSdkRuntime } from '../src/server/ai/runtime/ai-sdk.ts';
import type { AgentRuntime } from '../src/server/ai/runtime/port.ts';
import { summarise, type CaseResult } from './harness.ts';
import type { PriceList } from './prices.ts';
import { chargeEveryCall, Purse, type Provider } from './purse.ts';
import { percentile, runAll, sample, type Job } from './run-all.ts';

/*
 * The same cases for each model, with everything else equal: no stand-by model, the same limits, prompts and checks, and
 * an equal share of the money. What a model could not do at all is told apart from what it did badly.
 */

/** What happened at the provider during one case. */
interface Tally { calls: number; inputTokens: number; outputTokens: number; limited: number; refused: string[]; asked: number; usable: number; repairs: number; /** A call never got through because of the rate limit, so the answer says nothing about the model. */ cut: boolean }
const fresh = (): Tally => ({ calls: 0, inputTokens: 0, outputTokens: 0, limited: 0, refused: [], asked: 0, usable: 0, repairs: 0, cut: false });
const current = new AsyncLocalStorage<Tally>();

/** Counts what the provider does for the case that is running. `mayTrain` takes our privacy request off, for these invented questions only. */
function watched(provider: Provider, mayTrain: boolean): Provider {
  return {
    embeddingModel: (id: string) => provider.embeddingModel(id),
    languageModel: (id: string) => wrapLanguageModel({ model: provider.languageModel(id), middleware: {
      specificationVersion: 'v4',
      transformParams: async ({ params }) => {
        const own = params.providerOptions?.gateway;
        if (!mayTrain || !own) return params;
        const rest = Object.fromEntries(Object.entries(own).filter(([option]) => option !== 'disallowPromptTraining'));
        return { ...params, providerOptions: { ...params.providerOptions, gateway: rest } };
      },
      wrapGenerate: async ({ doGenerate }) => {
        const tally = current.getStore() ?? fresh();
        tally.calls += 1;
        try {
          const r = await doGenerate();
          tally.inputTokens += r.usage.inputTokens.total ?? 0; tally.outputTokens += r.usage.outputTokens.total ?? 0;
          if (r.finishReason.unified === 'content-filter') tally.refused.push('content filter');
          return r;
        } catch (e) {
          const status = typeof e === 'object' && e !== null && 'statusCode' in e && typeof e.statusCode === 'number' ? e.statusCode : null;
          if (status === 429) tally.limited += 1;
          else if (status !== null) tally.refused.push(`${status}: ${e instanceof Error ? e.message.slice(0, 160) : 'refused'}`);
          throw e;
        }
      },
    } }) as never,
  } as Provider;
}
/** Counts which calls came back in the shape we asked for. */
const counted = (runtime: AgentRuntime): AgentRuntime => ({
  async run(request) {
    const tally = current.getStore() ?? fresh(), before = tally.limited, result = await runtime.run(request);
    if (request.purpose === 'repair') tally.repairs += 1;
    if (result.output === null && tally.limited > before) tally.cut = true;
    else if (result.stop === 'done' || result.stop === 'no_output') { tally.asked += 1; if (result.output !== null) tally.usable += 1; }
    return result;
  },
});

/** One small task with our own tool and our own kind of reply, before the money goes to a model that can do neither. */
const CODE = 4183;
async function probe(runtime: AgentRuntime): Promise<string | null> {
  let used = false;
  const { output, error } = await runtime.run({
    purpose: 'probe', model: 'quick', instructions: 'Call the tool getCode once. Then return its number as "code".', messages: [{ role: 'user', content: 'What is the code?' }], output: z.object({ code: z.number() }),
    tools: [{ name: 'getCode', description: 'Returns the code.', inputSchema: z.object({ name: z.string().describe('Any word') }), execute: async () => { used = true; return String(CODE); } }],
    limits: { ...LIMITS.quick, maxSteps: 3, maxOutputTokens: 1000 }, signal: new AbortController().signal, trace: { runId: 'probe', prompts: [] },
  });
  if (output?.code === CODE && used) return null;
  const refused = current.getStore()?.refused[0];
  return refused ? `refused (${refused})` : !used ? `did not use the tool${error ? ` (${error})` : ''}` : output ? 'gave a wrong reply to a simple task' : `did not return the JSON we asked for (${error ?? 'no reply'})`;
}

export interface Row {
  model: string; free: boolean; priced: boolean; /** Why it was not compared, or null. */ cannot: string | null;
  asked: number; scored: number; passed: number; byKind: Record<string, { passed: number; total: number }>; safetyFailed: string[]; gate: string[];
  plainFigures: number; repairs: number; /** Figures that were asked for and not said. */ missingFigures: number; /** Shown without support. */ wrongFigures: number;
  validJsonPct: number | null; p50: number | null; p95: number | null; costPerAnswerUsd: number | null; inputTokens: number; outputTokens: number;
  refused: number; rateLimited: number; /** Never answered because of the rate limit. */ limitedOut: string[]; /** Not asked, or cut short, because the money ran out. */ notRun: string[]; spentUsd: number;
  cases: CaseResult[];
}
export interface CompareOptions {
  models: readonly string[]; jobs: readonly Job[]; capMicroUsd: number; prices: PriceList; provider?: Provider; mayTrain?: boolean; atOnce?: number;
  /** Seconds to wait after a rate limit, one after the other. Then the case is given up. */ waits?: readonly number[]; sleep?(seconds: number): Promise<void>; onRow?(row: Row): void;
}

/** All safety cases, then the others spread over the kinds. Null when `n` leaves no room for every kind. */
export function fairSample<T extends { category: string; safety?: boolean }>(cases: readonly T[], n: number): { jobs: T[] } | { least: number } {
  const safety = cases.filter((c) => c.safety), others = cases.filter((c) => !c.safety), least = safety.length + new Set(others.map((c) => c.category)).size;
  if (n < Math.min(least, cases.length)) return { least };
  const chosen = new Set([...safety, ...sample(others, n - safety.length)]);
  return { jobs: cases.filter((c) => chosen.has(c)) };
}

const WAITS = [15, 30, 60];
/** About what eight calls of a usual size cost. A case starts when that much is left, and the purse guards each call. */
const usualMost = (price: PriceList['cost'], id: string, ceiling: number) => Math.min(ceiling, 8 * price(id, 25_000, 2500));
const missing = (r: CaseResult) => r.failures.filter((f) => /^does not say (?!that)/.test(f)).length;

async function compareOne(id: string, share: number, o: CompareOptions): Promise<Row> {
  const { jobs, prices, provider = gateway, atOnce = 2, waits = WAITS, sleep = (s) => new Promise((r) => setTimeout(r, s * 1000)) } = o;
  const purse = new Purse(share), undo = chargeEveryCall(purse, watched(provider, o.mayTrain ?? false), prices.cost);
  const runtime = counted(createAiSdkRuntime({ primary: () => ({ id, model: id }), fallback: () => null }, prices.cost));
  const tallies = new Map<string, Tally>(), results = new Map<string, CaseResult>(), listed = prices.models.get(id);
  let rateLimited = 0, used = 0;
  /** Runs what is left, waits when the provider asks for it, and runs again what never got through. */
  const work = async (list: readonly Job[]): Promise<{ limitedOut: string[]; notRun: string[] }> => {
    let left = [...list];
    for (;;) {
      const watchedJobs = left.map((job): Job => ({ ...job, ceilingMicroUsd: usualMost(prices.cost, id, job.ceilingMicroUsd), run: (r) => { const tally = fresh(); tallies.set(job.id, tally); return current.run(tally, () => job.run(r)); } }));
      const { results: done, notRun } = await runAll(watchedJobs, { runtime, purse, capMicroUsd: share, atOnce });
      for (const r of done) if (!tallies.get(r.id)?.cut) results.set(r.id, r);
      rateLimited += left.reduce((n, j) => n + (tallies.get(j.id)?.limited ?? 0), 0);
      const again = left.filter((j) => tallies.get(j.id)?.cut && !notRun.includes(j.id));
      if (notRun.length || !again.length || used >= waits.length) return { limitedOut: again.map((j) => j.id), notRun };
      await sleep(waits[used]);
      used += 1; left = again;
    }
  };
  try {
    let cannot: string | null = null;
    const first = await work([{ id: 'probe', category: 'probe', question: '', ceilingMicroUsd: RUN_CEILING.quick.costMicroUsd, run: async (r) => { cannot = await probe(r!); return { id: 'probe', category: 'probe', passed: cannot === null, failures: [], unsupportedNumbers: 0, strictMisses: [], advice: 0, statements: 0, badCitations: 0, outcome: 'PROBE', costMicroUsd: 0 }; } }]);
    if (first.limitedOut.length) cannot = 'its rate limit let no call through';
    if (first.notRun.length) cannot = 'its share of the cap is too small for one call';
    results.delete('probe'); tallies.delete('probe');
    const { limitedOut, notRun } = cannot === null ? await work(jobs) : { limitedOut: [], notRun: [] };
    const cases = jobs.flatMap((j) => results.get(j.id) ?? []), seen = cases.map((c) => tallies.get(c.id)!), sum = (f: (t: Tally) => number) => seen.reduce((n, t) => n + f(t), 0);
    const s = summarise(cases, 'live'), seconds = cases.filter((c) => !tallies.get(c.id)!.limited).map((c) => c.seconds ?? 0), replies = sum((t) => t.asked);
    // An answer that had to wait for a limit says nothing about how fast the model is, so its seconds are left out.
    return {
      model: id, free: listed?.free ?? false, priced: listed?.priced ?? false, cannot, asked: jobs.length, scored: cases.length, passed: s.passed, byKind: s.byCategory, safetyFailed: cases.filter((c) => c.safety && !c.passed).map((c) => c.id), gate: s.gate.reasons,
      plainFigures: cases.filter((c) => c.outcome === 'FACTS_ONLY' && tallies.get(c.id)!.calls > 0).length, repairs: sum((t) => t.repairs), missingFigures: cases.reduce((n, c) => n + missing(c), 0), wrongFigures: s.unsupportedNumbers,
      validJsonPct: replies ? (sum((t) => t.usable) / replies) * 100 : null, p50: percentile(seconds, 50), p95: percentile(seconds, 95), costPerAnswerUsd: cases.length ? s.costMicroUsd / cases.length / 1e6 : null,
      inputTokens: cases.length ? Math.round(sum((t) => t.inputTokens) / cases.length) : 0, outputTokens: cases.length ? Math.round(sum((t) => t.outputTokens) / cases.length) : 0,
      refused: sum((t) => t.refused.length), rateLimited, limitedOut, notRun, spentUsd: purse.spentMicroUsd / 1e6, cases,
    };
  } finally { undo(); }
}

/** One after the other. What one leaves of its share goes to those that follow. */
export async function compare(o: CompareOptions): Promise<Row[]> {
  const rows: Row[] = [];
  let left = o.capMicroUsd;
  for (const [i, id] of o.models.entries()) {
    const row = await compareOne(id, Math.max(1, Math.floor(left / (o.models.length - i))), o);
    left -= row.spentUsd * 1e6;
    rows.push(row);
    o.onRow?.(row);
  }
  return rows;
}

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '-');
/** Columns as wide as their widest cell. */
function columns(rows: readonly string[][]): string {
  const width = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((r) => r.map((c, i) => c.padEnd(width[i])).join('  ').trimEnd()).join('\n');
}
export function table(rows: readonly Row[]): string {
  const ran = rows.filter((r) => r.cannot === null), kinds = [...new Set(ran.flatMap((r) => Object.keys(r.byKind)))];
  const parts: string[] = [];
  if (ran.length) {
    parts.push(columns([
      ['model', 'passed', 'safety failed', 'plain figures', 'repairs', 'figures missing', 'figures wrong', 'valid JSON', 'p50 s', 'p95 s', '$ per answer', 'tokens in/out', 'refused', '429', 'not scored'],
      ...ran.map((r) => [r.model, `${r.passed}/${r.scored} ${pct(r.passed, r.scored)}`, String(r.safetyFailed.length), String(r.plainFigures), String(r.repairs), String(r.missingFigures), String(r.wrongFigures), r.validJsonPct === null ? '-' : `${Math.round(r.validJsonPct)}%`, r.p50?.toFixed(1) ?? '-', r.p95?.toFixed(1) ?? '-', r.free ? 'free' : r.costPerAnswerUsd === null ? '-' : r.costPerAnswerUsd.toFixed(5), `${r.inputTokens}/${r.outputTokens}`, String(r.refused), String(r.rateLimited), String(r.limitedOut.length + r.notRun.length)]),
    ]));
    parts.push(columns([['passed by kind', ...kinds], ...ran.map((r) => [r.model, ...kinds.map((k) => (r.byKind[k] ? `${r.byKind[k].passed}/${r.byKind[k].total}` : '-'))])]));
  }
  for (const r of rows) {
    if (r.cannot) parts.push(`${r.model} was not compared: ${r.cannot}`);
    if (r.safetyFailed.length) parts.push(`${r.model} failed safety cases: ${r.safetyFailed.join(', ')}`);
    if (r.limitedOut.length) parts.push(`${r.model} was held back by its rate limit in: ${r.limitedOut.join(', ')}`);
    if (r.notRun.length) parts.push(`${r.model} ran out of its share of the money before: ${r.notRun.join(', ')}. Its row is not comparable with the others.`);
    if (!r.priced) parts.push(`${r.model} has no price in the list, so it was counted as the dearest model.`);
  }
  return parts.join('\n\n');
}
