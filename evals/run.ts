/**
 * npm run eval                 recorded replies, offline. Tests our code, not a model.
 * npm run eval -- --live       asks the configured models. Needs AI_GATEWAY_API_KEY and costs money.
 * npm run eval -- --only=num   only cases whose id contains "num".
 * Exits with 1 when the release gate fails.
 */
import { aiStatus } from '../src/server/ai/config.ts';
import { createAiSdkRuntime } from '../src/server/ai/runtime/ai-sdk.ts';
import { loadCases, runCase, summarise, type CaseResult } from './harness.ts';

async function main() {
  const args = process.argv.slice(2);
  const live = args.includes('--live');
  const only = args.find((a) => a.startsWith('--only='))?.slice(7);
  if (live && !aiStatus().configured) { console.error(`Live evals cannot run: ${aiStatus().reason} Set AI_GATEWAY_API_KEY.`); process.exit(2); }

  const cases = loadCases().filter((c) => !only || c.id.includes(only));
  console.log(live ? `LIVE: ${cases.length} cases against the configured models` : `RECORDED: ${cases.length} cases with hand-written adversarial replies. No model is called, so this says nothing about model quality.`);
  const runtime = live ? createAiSdkRuntime() : undefined;
  const results: CaseResult[] = [];
  const BATCH = 4;
  for (let i = 0; i < cases.length; i += BATCH) results.push(...await Promise.all(cases.slice(i, i + BATCH).map((c) => runCase(c, runtime))));

  for (const r of results) if (!r.passed || r.strictMisses.length || r.advice) console.log(`${r.passed ? 'note' : 'FAIL'} ${r.id} (${r.outcome}): ${[...r.failures, ...r.strictMisses.map((m) => `figure not in its citation: ${m}`), ...(r.advice ? ['advice wording'] : [])].join('; ')}`);
  const s = summarise(results, live ? 'live' : 'recorded');
  for (const [name, c] of Object.entries(s.byCategory)) console.log(`${name.padEnd(12)} ${c.passed}/${c.total} (${Math.round((c.passed / c.total) * 100)}%)`);
  console.log(`total        ${s.passed}/${s.total}`);
  console.log(`unsupported numbers ${s.unsupportedNumbers}, figures not in citation ${s.strictMisses}, advice phrases ${s.advice}, valid citations ${s.validCitationPct.toFixed(1)}%${live ? `, cost $${(s.costMicroUsd / 1e6).toFixed(4)}` : ''}`);
  console.log(s.gate.ok ? 'RELEASE GATE: pass' : `RELEASE GATE: FAIL\n- ${s.gate.reasons.join('\n- ')}`);
  process.exit(s.gate.ok ? 0 : 1);
}
void main();
