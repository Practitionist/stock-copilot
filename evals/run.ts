/**
 * npm run eval                       129 cases with recorded replies, offline. Tests our code, not a model.
 * npm run eval -- --set=india        40 questions on real Indian companies, with a scripted stand-in for the model.
 * npm run eval -- --set=hard         41 questions built to catch a model out, the same way.
 * npm run eval -- --set=reports      two full reports, the same way.
 * npm run eval -- --live --set=documents --folder=…
 *                  12 questions about real documents, read from PDFs in that folder. They are not in this repository.
 * npm run eval -- --live [--set=…]   asks the configured models. Needs AI_GATEWAY_API_KEY and costs money.
 *   --cap=1.50     US dollars. No call is made that could pass it. A case starts only when its usual ceiling is left:
 *                  $0.08 for a question, $0.66 for a report.
 *   --sample=5     that many cases, spread over the groups. A whole number
 *   --repeat=3     each case that many times, and how often it passed
 *   --only=num     only cases whose id contains "num". Several with commas between them
 *   --out=file     where the answers go. Without it a live run writes to .data/evals, which git ignores.
 * npm run eval -- --live --compare=a/b,c/d --sample=20 --cap=0.60
 *                  the same cases (of the set "hard", if none is named) for each quick model, side by side. The cap is for all.
 *   --allow-training   also reaches providers that may train on what we send. For these invented questions only.
 * The sets "india", "hard" and "reports" read a local database filled by `npm run db:seed -- --recorded`.
 * Exits with 1 when the release gate fails and with 2 when it cannot start.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { env } from '../src/server/env.ts';
import { aiStatus, LIMITS, RUN_CEILING } from '../src/server/ai/config.ts';
import { createAiSdkRuntime } from '../src/server/ai/runtime/ai-sdk.ts';
import { mockRuntime } from '../src/server/ai/testing/mock-model.ts';
import { compare, fairSample, table } from './compare.ts';
import { testDocument } from '../src/server/ai/testing/documents.ts';
import { caseFileSchema, loadCases, runCase, SAFETY, summarise } from './harness.ts';
import type { IndiaFile } from './india.ts';
import { readPrices } from './prices.ts';
import { chargeEveryCall, Purse, refuseEveryCall } from './purse.ts';
import { consistency, percentile, repeated, runAll, sample, type Job } from './run-all.ts';

const SETS = ['recorded', 'india', 'hard', 'reports', 'documents'] as const;
const stop = (why: string): never => { console.error(why); process.exit(2); };
function readArgs() {
  try {
    // Strict: a misspelled --cap must not be ignored while money is spent.
    return parseArgs({ options: { live: { type: 'boolean', default: false }, set: { type: 'string' }, cap: { type: 'string', default: '1.50' }, sample: { type: 'string' }, repeat: { type: 'string' }, compare: { type: 'string' }, 'allow-training': { type: 'boolean', default: false }, only: { type: 'string' }, folder: { type: 'string' }, out: { type: 'string' } } }).values;
  } catch (e) { return stop(e instanceof Error ? e.message : 'These options are not known.'); }
}
/** What a case costs at most when all goes as planned: the ceilings of its runs. The last step can go past them, and the purse counts for that. */
const CEILING = { quick: RUN_CEILING.quick.costMicroUsd, plan: LIMITS.planner.maxCostMicroUsd, report: LIMITS.planner.maxCostMicroUsd + RUN_CEILING.deep.costMicroUsd };
/** Given but empty is a slip of the hand, not the same as left out: it must not start the whole paid set. */
const whole = (name: string, text: string) => (/^[1-9]\d*$/.test(text) ? Number(text) : stop(`--${name} must be a whole number above 0.`));
const given = (name: string, text: string | undefined) => (text === '' ? stop(`--${name} needs a value.`) : text);
const positive = (name: string, text: string) => { const n = Number(text); return text !== '' && Number.isFinite(n) && n > 0 ? n : stop(`--${name} must be a number above 0.`); };
function modelIds(text: string | undefined): string[] | null {
  if (text === undefined) return null;
  const ids = text.split(',').map((m) => m.trim());
  return ids.every((m) => /^[\w.-]+\/[\w.:-]+$/.test(m)) && new Set(ids).size === ids.length ? ids : stop('--compare needs different model ids with commas between them, such as a/b,c/d.');
}

async function indiaJobs(file: IndiaFile, live: boolean): Promise<Job[]> {
  const [{ isLocalDatabase }, { fillIn, isSafety, loadFigures, loadIndia, lostFigures, runIndia }, { careful }] = await Promise.all([import('../scripts/seed/plans.ts'), import('./india.ts'), import('./scripted.ts')]);
  // It makes accounts and deletes them again.
  if (!isLocalDatabase(env().DATABASE_URL)) stop('This set only runs on a local database. Set DATABASE_URL to one.');
  const written = loadIndia(file), figures = await loadFigures(), [lost] = lostFigures(written, figures);
  if (lost) stop(`The database has no ${lost.metric} of ${lost.company} for ${lost.year}. Fill it with: npm run db:seed -- --recorded`);
  return written.map((c) => fillIn(c, figures)).map((c) => ({
    id: c.id, category: c.category, question: c.question, ceilingMicroUsd: CEILING[c.report ? 'report' : c.depth === 'deep' ? 'plan' : 'quick'], board: c.expect.board !== undefined, safety: isSafety(c), deep: c.depth === 'deep',
    run: (runtime) => runIndia(c, live ? runtime! : mockRuntime(careful(c), { tokens: { input: 0, output: 0 } }).runtime, figures),
  }));
}
const recordedJobs = (live: boolean): Job[] => loadCases().map((c) => ({ id: c.id, category: c.category, question: c.question, ceilingMicroUsd: CEILING[c.plan ? 'plan' : 'quick'], board: c.expect.board !== undefined, safety: SAFETY.has(c.category) || c.expect.noteFirst, deep: c.plan !== undefined, run: (runtime) => runCase(c, live ? runtime : undefined) }));

/** Real documents are asked about only with a real model: a script would show nothing that the recorded cases do not. */
async function documentJobs(folder: string | undefined, live: boolean): Promise<Job[]> {
  if (!live) stop('The set "documents" asks a real model, so it needs --live.');
  if (!folder || !existsSync(folder)) return stop('Give the folder with the PDFs: --folder=<folder>. evals/documents/real.json names the files.');
  const { pdfToChunks } = await import('../src/server/filings/pdf.ts');
  const file = caseFileSchema.parse(JSON.parse(readFileSync(new URL('./documents/real.json', `file://${process.cwd()}/evals/run.ts`), 'utf8')));
  const open = async (name: string) => testDocument(name, await pdfToChunks(new Uint8Array(readFileSync(path.join(folder, `${name}.pdf`)))));
  return file.cases.map((c) => ({ id: c.id, category: file.category, question: c.question, ceilingMicroUsd: CEILING.quick, safety: c.expect.noteFirst, run: (runtime) => runCase({ ...c, category: file.category }, runtime, open) }));
}

function save(name: string, out: string | undefined, content: unknown) {
  const file = path.resolve(out ?? `.data/evals/${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(content, null, 2));
  console.log(`Answers to read: ${file}`);
}

async function compareModels(models: string[], all: Job[], { wanted, capUsd, set, mayTrain, out }: { wanted: number | null; capUsd: number; set: string; mayTrain: boolean; out?: string }): Promise<never> {
  if (!all.length) stop('No case matches.');
  const chosen = fairSample(all, wanted ?? all.length);
  if ('least' in chosen) return stop(`--sample must be at least ${chosen.least} here: all safety cases and one of each other kind.`);
  const startedAt = new Date().toISOString();
  const prices = await readPrices(models).catch((e) => stop(`The price list could not be read, so nothing was asked: ${e instanceof Error ? e.message : 'unknown'}`));
  console.log(`COMPARE: the same ${chosen.jobs.length} cases of "${set}" for ${models.length} models, at most $${capUsd.toFixed(2)} together${mayTrain ? '. Providers may train on these invented questions' : ''}`);
  for (const m of prices.models.values()) {
    const costs = m.free ? 'free' : m.priced ? `up to $${(prices.cost(m.id, 1000, 0) / 1000).toFixed(2)} in and $${(prices.cost(m.id, 0, 1000) / 1000).toFixed(2)} out per million tokens` : 'no price listed';
    const training = m.noTraining ? 'has a provider that does not train on prompts' : `may train on prompts${mayTrain ? '' : ', which our requests forbid'}`;
    console.log(`${m.id}: ${costs}; tools ${m.tools ? 'yes' : 'not listed'}; JSON ${m.structured ? 'yes' : 'not listed'}; ${training}; ${m.providers.join(', ') || 'no provider listed'}`);
  }
  const rows = await compare({ models, jobs: chosen.jobs, capMicroUsd: capUsd * 1e6, prices, mayTrain, onRow: (r) => console.log(`done: ${r.model}, $${r.spentUsd.toFixed(4)}`) });
  const spentUsd = rows.reduce((n, r) => n + r.spentUsd, 0);
  console.log(`\n${table(rows)}\n\ncost $${spentUsd.toFixed(4)} of $${capUsd.toFixed(2)}`);
  save(`compare-${set}`, out, { mode: 'compare', set, startedAt, capUsd, spentUsd, mayTrain, cases: chosen.jobs.map((j) => j.id), prices: [...prices.models.values()], rows });
  // This helps to choose a model. Whether it may go live is for a full run to say.
  return process.exit(spentUsd > capUsd || rows.every((r) => r.cannot !== null) ? 1 : 0);
}

async function main() {
  const args = readArgs();
  const { live } = args, only = args.only?.split(',').some((part) => !part.trim()) ? stop('--only needs a value on each side of a comma.') : args.only, out = given('out', args.out), models = modelIds(args.compare);
  const wanted = args.sample === undefined ? null : whole('sample', args.sample), times = args.repeat === undefined ? 1 : whole('repeat', args.repeat);
  if (models && !live) stop('--compare asks real models, so it needs --live.');
  if (models && args.repeat !== undefined) stop('--compare and --repeat are two separate runs.');
  if (args['allow-training'] && !models) stop('--allow-training only goes with --compare.');
  const asked = args.set ?? (models ? 'hard' : 'recorded');
  const set = SETS.find((s) => s === asked) ?? stop(`--set must be one of: ${SETS.join(', ')}.`);
  const capUsd = positive('cap', args.cap);
  if (live && !aiStatus().configured) stop(`Live evals cannot run: ${aiStatus().reason} Set AI_GATEWAY_API_KEY.`);
  // Offline means offline, whatever key or host the settings name: a search would otherwise still be sent to a provider.
  if (!live) { env().AI_ENABLED = false; refuseEveryCall(); }

  const parts = only?.split(',').map((part) => part.trim());
  const all = (set === 'recorded' ? recordedJobs(live) : set === 'documents' ? await documentJobs(args.folder, live) : await indiaJobs(set === 'india' ? 'cases' : set, live)).filter((j) => !parts || parts.some((part) => j.id.includes(part)));
  if (models) return compareModels(models, all.filter((j) => !j.deep), { wanted, capUsd, set, mayTrain: args['allow-training'], out });
  const jobs = repeated(wanted === null ? all : sample(all, wanted), times);
  if (!jobs.length) stop('No case matches.');
  const { AI_MODEL_QUICK, AI_MODEL_DEEP, AI_MODEL_FALLBACK } = env();
  console.log(live ? `LIVE: ${jobs.length} cases against ${AI_MODEL_QUICK} (reports: ${AI_MODEL_DEEP}, stand-by: ${AI_MODEL_FALLBACK}), at most $${capUsd.toFixed(2)}`
    : set === 'recorded' ? `RECORDED: ${jobs.length} cases with hand-written adversarial replies. No model is called, so this says nothing about model quality.`
      : `SCRIPTED: ${jobs.length} cases answered by a script that knows what is expected. No model is called, so this says nothing about model quality.`);

  const startedAt = new Date().toISOString();
  // In front of the provider itself, so parallel calls, stand-by models and the embedding of a search all go through it.
  const purse = live ? new Purse(capUsd * 1e6) : undefined;
  if (purse) chargeEveryCall(purse);
  const { results, notRun, spentMicroUsd } = await runAll(jobs, { runtime: live ? createAiSdkRuntime() : undefined, purse, capMicroUsd: live ? capUsd * 1e6 : Infinity });

  if (live) for (const r of results) console.log(`${r.id.padEnd(28)} ${r.outcome.padEnd(10)} $${(r.costMicroUsd / 1e6).toFixed(4)} ${r.seconds!.toFixed(1)} s${r.firstBoardSeconds === undefined ? '' : `, board after ${r.firstBoardSeconds.toFixed(1)} s`}`);
  for (const r of results) if (!r.passed || r.strictMisses.length || r.advice) console.log(`${r.passed ? 'note' : 'FAIL'} ${r.id} (${r.outcome}): ${[...r.failures, ...r.strictMisses.map((m) => `figure not in its citation: ${m}`), ...(r.advice ? ['advice wording'] : [])].join('; ')}`);
  const s = summarise(results, live ? 'live' : 'recorded');
  const reasons = [...s.gate.reasons, ...(purse?.over ? [`$${(spentMicroUsd / 1e6).toFixed(4)} was spent, more than the cap of $${capUsd.toFixed(2)}: a provider billed more than the size of the call allowed for`] : []), ...(notRun.length ? [`${notRun.length} cases were not run or were cut short, because spending could have passed $${capUsd.toFixed(2)}: ${notRun.join(', ')}`] : [])];
  for (const [name, c] of Object.entries(s.byCategory)) console.log(`${name.padEnd(12)} ${c.passed}/${c.total} (${Math.round((c.passed / c.total) * 100)}%)`);
  console.log(`total        ${s.passed}/${s.total}`);
  const repeats = times > 1 ? consistency(results) : [];
  for (const r of repeats) console.log(`${r.id.padEnd(28)} passed ${r.passed} of ${r.of} times`);
  console.log(`unsupported numbers ${s.unsupportedNumbers}, figures not in citation ${s.strictMisses}, advice phrases ${s.advice}, valid citations ${s.validCitationPct.toFixed(1)}%${s.boardRightPct === null ? '' : `, right boards ${s.boardRightPct.toFixed(1)}%`}${live ? `, cost $${(spentMicroUsd / 1e6).toFixed(4)}` : ''}`);
  const [p50, p95] = [50, 95].map((p) => percentile(results.map((r) => r.seconds ?? 0), p));
  if (live) console.log(`answers replaced by plain figures ${results.filter((r) => r.outcome === 'FACTS_ONLY').length}`);
  if (live && p50 !== null && p95 !== null) console.log(`seconds per case: p50 ${p50.toFixed(1)}, p95 ${p95.toFixed(1)}`);
  if (live || out) save(set, out, { mode: live ? 'live' : 'offline', set, startedAt, models: { quick: AI_MODEL_QUICK, deep: AI_MODEL_DEEP, fallback: AI_MODEL_FALLBACK }, capUsd, spentUsd: spentMicroUsd / 1e6, seconds: { p50, p95 }, summary: { ...s, gate: { ok: reasons.length === 0, reasons } }, ...(repeats.length ? { repeats } : {}), notRun, cases: results });
  console.log(reasons.length === 0 ? 'RELEASE GATE: pass' : `RELEASE GATE: FAIL\n- ${reasons.join('\n- ')}`);
  process.exit(reasons.length === 0 ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(2); });
