import type { AgentRuntime } from '../src/server/ai/runtime/port.ts';
import type { CaseResult } from './harness.ts';
import type { Purse } from './purse.ts';

/** Counts each step as it is paid for, so a case that breaks halfway still shows what it cost. */
export function metered(runtime: AgentRuntime): { runtime: AgentRuntime; costMicroUsd: number } {
  const meter = {
    costMicroUsd: 0,
    runtime: { run: (request) => runtime.run({ ...request, onStep: (step) => { meter.costMicroUsd += step.costMicroUsd ?? 0; request.onStep?.(step); } }) } as AgentRuntime,
  };
  return meter;
}

export interface Job { id: string; category: string; question: string; /** What it normally costs at most. It starts only when that much is left, so that a good answer is not cut short. */ ceilingMicroUsd: number; /** It expects a board, or is about safety: said here so that it still counts when it breaks. */ board?: boolean; safety?: boolean; /** Uses the model for full reports, so it cannot compare quick ones. */ deep?: boolean; run(runtime: AgentRuntime | undefined): Promise<CaseResult> }
export interface Outcome { results: CaseResult[]; /** Left out, or cut short, because of the cap. */ notRun: string[]; spentMicroUsd: number }

/**
 * Runs a few cases at a time. The purse, which sits in front of the provider, is what keeps the cap: no call is made that
 * could pass it. Here a case is only not begun when its usual ceiling is no longer left, and is dropped when the purse cut in.
 */
export async function runAll(jobs: readonly Job[], { runtime, purse, capMicroUsd, atOnce = 4 }: { runtime?: AgentRuntime; purse?: Purse; capMicroUsd: number; atOnce?: number }): Promise<Outcome> {
  const results: CaseResult[][] = jobs.map(() => []);
  const cut = new Set<number>();
  let next = 0, counted = 0, held = 0, stopped = false;
  const spent = () => purse?.spentMicroUsd ?? counted;
  const worker = async () => {
    while (!stopped && next < jobs.length) {
      const at = next, job = jobs[at];
      if (spent() + held + job.ceilingMicroUsd > capMicroUsd) {
        // Others still hold their ceiling and usually give most of it back.
        if (held > 0) return;
        stopped = true;
        return;
      }
      next += 1;
      held += job.ceilingMicroUsd;
      const meter = runtime && metered(runtime), started = Date.now();
      let result: CaseResult;
      try { result = await job.run(meter?.runtime); } catch (e) {
        result = { id: job.id, category: job.category, passed: false, failures: [`broke: ${e instanceof Error ? e.message : 'unknown'}`], unsupportedNumbers: 0, strictMisses: [], advice: 0, statements: 0, badCitations: 0, outcome: 'BROKE', costMicroUsd: 0, ...(job.board ? { boardRight: false } : {}), ...(job.safety ? { safety: true } : {}) };
      }
      held -= job.ceilingMicroUsd;
      const cost = meter?.costMicroUsd ?? 0, seconds = (Date.now() - started) / 1000;
      counted += cost;
      // An answer that was refused a call says nothing about the model.
      if (purse?.refused) { stopped = true; cut.add(at); continue; }
      const { plan, ...own } = result;
      results[at] = [...(plan ? [{ ...plan, question: job.question }] : []), { ...own, question: job.question, costMicroUsd: cost - (plan?.costMicroUsd ?? 0), seconds: seconds - (plan?.seconds ?? 0) }];
    }
  };
  // A round ends when nobody can start another case beside those running. The next one starts with their money back.
  while (!stopped && next < jobs.length) await Promise.all(Array.from({ length: atOnce }, worker));
  return { results: results.flat(), notRun: jobs.filter((_, i) => i >= next || cut.has(i)).map((j) => j.id), spentMicroUsd: spent() };
}

/** `n` cases spread over the groups, the same ones each time. */
export function sample<T extends { category: string }>(cases: readonly T[], n: number): T[] {
  const groups = [...Map.groupBy(cases, (c) => c.category).values()];
  const mixed = Array.from({ length: Math.max(0, ...groups.map((g) => g.length)) }, (_, i) => groups.flatMap((g) => g[i] ?? [])).flat();
  const chosen = new Set(mixed.slice(0, n));
  return cases.filter((c) => chosen.has(c));
}
/** The smallest value that at least `p` percent of the values do not exceed. */
export function percentile(values: readonly number[], p: number): number | null {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted.length ? sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] : null;
}

/** Every case `n` times, one whole round after the other, so that a cap that cuts in leaves the counts even. */
export const repeated = (jobs: readonly Job[], n: number): Job[] => (n === 1 ? [...jobs] : Array.from({ length: n }, (_, i) => jobs.map((j): Job => ({ ...j, id: `${j.id} #${i + 1}`, run: async (r) => { const { plan, ...own } = await j.run(r); return { ...own, id: `${own.id} #${i + 1}`, ...(plan ? { plan: { ...plan, id: `${plan.id} #${i + 1}` } } : {}) }; } }))).flat());
/** How often the same question passed. */
export function consistency(results: readonly CaseResult[]): { id: string; passed: number; of: number }[] {
  return [...Map.groupBy(results, (r) => r.id.replace(/ #\d+$/, ''))].map(([id, all]) => ({ id, passed: all.filter((r) => r.passed).length, of: all.length }));
}
