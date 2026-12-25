import type { AgentRuntime } from '../src/server/ai/runtime/port.ts';
import type { CaseResult } from './harness.ts';

/** Counts each step as it is paid for, so a case that breaks halfway still shows what it cost. */
export function metered(runtime: AgentRuntime): { runtime: AgentRuntime; costMicroUsd: number } {
  const meter = {
    costMicroUsd: 0,
    runtime: { run: (request) => runtime.run({ ...request, onStep: (step) => { meter.costMicroUsd += step.costMicroUsd ?? 0; request.onStep?.(step); } }) } as AgentRuntime,
  };
  return meter;
}

export interface Job { id: string; category: string; question: string; /** The most this case may cost. A case starts only when that much is left. */ ceilingMicroUsd: number; run(runtime: AgentRuntime | undefined): Promise<CaseResult> }
export interface Outcome { results: CaseResult[]; /** Left out because the money could have run out. */ notRun: string[]; spentMicroUsd: number }

/** Runs a few cases at a time and stops for good before the cap could be passed. */
export async function runAll(jobs: readonly Job[], { runtime, capMicroUsd, atOnce = 4 }: { runtime?: AgentRuntime; capMicroUsd: number; atOnce?: number }): Promise<Outcome> {
  const results: CaseResult[] = new Array(jobs.length);
  let next = 0, spent = 0, held = 0, stopped = false;
  const worker = async () => {
    while (!stopped && next < jobs.length) {
      const at = next, job = jobs[at];
      if (spent + held + job.ceilingMicroUsd > capMicroUsd) {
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
        result = { id: job.id, category: job.category, passed: false, failures: [`broke: ${e instanceof Error ? e.message : 'unknown'}`], unsupportedNumbers: 0, strictMisses: [], advice: 0, statements: 0, badCitations: 0, outcome: 'BROKE', costMicroUsd: 0 };
      }
      held -= job.ceilingMicroUsd;
      spent += meter?.costMicroUsd ?? 0;
      results[at] = { ...result, question: job.question, costMicroUsd: meter?.costMicroUsd ?? 0, seconds: (Date.now() - started) / 1000 };
    }
  };
  // A round ends when nobody can start another case beside those running. The next one starts with their money back.
  while (!stopped && next < jobs.length) await Promise.all(Array.from({ length: atOnce }, worker));
  return { results: results.filter(Boolean), notRun: jobs.slice(next).map((j) => j.id), spentMicroUsd: spent };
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
