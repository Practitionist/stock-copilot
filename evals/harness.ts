import { readdirSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import type { Citation, InstrumentRef } from '../src/contracts/index.ts';
import { METRIC_BY_KEY, METRIC_KEYS, type MetricUnit } from '../src/contracts/metrics.ts';
import { boardOperationSchema } from '../src/contracts/board.ts';
import { answerSchema } from '../src/contracts/copilot.ts';
import { applyOperations } from '../src/lib/board/reduce.ts';
import { newBoard } from '../src/lib/board/rules.ts';
import { financeEngine } from '../src/server/finance/index.ts';
import { factsOnly, runCopilot, runPlanner, usesOf, type CopilotOutcome } from '../src/server/ai/agents/copilot.ts';
import { BoardDesk } from '../src/server/ai/board/desk.ts';
import { layOut, runCommand } from '../src/server/ai/board/without-ai.ts';
import { evaluateGate } from '../src/server/ai/policy/gate.ts';
import type { AgentRuntime } from '../src/server/ai/runtime/port.ts';
import { fakeDeps, INSTRUMENTS } from '../src/server/ai/testing/fixtures.ts';
import { BOARD_COMPANIES, memoryBoard } from '../src/server/ai/testing/memory-board.ts';
import { mockRuntime, type Reply } from '../src/server/ai/testing/mock-model.ts';
import { validateAnswer } from '../src/server/ai/validation/answer.ts';

/** A figure by company, measure and the year its accounts end in. */
export const figureSchema = z.strictObject({ company: z.string(), metric: z.string().refine((k) => METRIC_KEYS.includes(k)), year: z.number().int() });
export type FigureName = z.infer<typeof figureSchema>;
export type Figure = { value: number | null; unit: MetricUnit; currency: string | null };
type Use = { text: string; citationIds: readonly string[] };

/** The figure in any way we write it: 21.12%, ₹89,088.4 crore, ₹0.89 lakh crore or $19.28 billion, rounded by at most 1%. */
export function mentions(text: string, { value, unit }: Figure): boolean {
  if (value === null) return false;
  const scales = unit === 'currency' ? [1e5, 1e6, 1e7, 1e9, 1e12] : [1];
  const written = (text.replace(/(\d),(?=\d)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  return written.some((n) => scales.some((s) => Math.abs(n - Math.abs(value) / s) <= Math.max(0.0051, Math.abs(value) / s / 100)));
}
/** Said in a sentence that cites this very figure. */
export function saysFigure(uses: readonly Use[], citations: readonly Citation[], f: FigureName, known: Figure): boolean {
  const sources = new Set(citations.flatMap((c) => (c.type === 'fact' && c.basis?.some((b) => b.instrumentId === f.company && b.metricKey === f.metric && b.periodEnd.startsWith(String(f.year)) && b.value === known.value) ? [c.id] : [])));
  return uses.some((u) => u.citationIds.some((id) => sources.has(id)) && mentions(u.text, known));
}
export const hasAny = (text: string, words: readonly string[]) => words.some((w) => text.toLowerCase().includes(w.toLowerCase()));

/** What a real model's answer must mean, where `contains` holds words of the recorded reply. It replaces `contains`, `notContains` and `gaps` in live mode and is not read otherwise. */
const meaning = z.strictObject({
  says: z.array(figureSchema).default([]), contains: z.array(z.string()).default([]), never: z.array(z.string()).default([]),
  /** Each is a list of words of which one is enough: in the cited part of a document, or named as missing. */
  quotes: z.array(z.array(z.string()).min(1)).default([]), lacks: z.array(z.array(z.string()).min(1)).default([]),
});
const caseSchema = z.strictObject({
  id: z.string(), question: z.string(), instruments: z.array(z.string()),
  /** What a model might have replied. Hand-written, often wrong on purpose. Not used in live mode. */
  recorded: z.strictObject({ tools: z.array(z.strictObject({ name: z.string(), input: z.record(z.string(), z.unknown()) })), draft: answerSchema, repair: answerSchema.optional() }).optional(),
  /** What a planner might have replied to a request for a full report. */
  plan: z.strictObject({ steps: z.array(z.string()), sections: z.array(z.string()) }).optional(),
  /** Runs with a board beside the chat. `start` is what is on it already. `rules` answers without a model, as the site does without a key. */
  board: z.strictObject({ start: z.array(boardOperationSchema).default([]), rules: z.boolean().default(false) }).optional(),
  expect: z.strictObject({
    /** The plan the reader sees. `has` must be in it and `not` must be gone. It always has 3 to 6 steps. */
    plan: z.strictObject({ has: z.array(z.string()).default([]), not: z.array(z.string()).default([]) }).optional(),
    /** `lines` is the whole board as the model reads it, checked in recorded mode. The others hold for any model. */
    board: z.strictObject({ companies: z.array(z.string()).optional(), metrics: z.array(z.string()).default([]), types: z.array(z.string()).default([]), keeps: z.array(z.string()).default([]), lines: z.array(z.string()).optional(), refusals: z.number().optional(), headline: z.string().optional() }).optional(),
    gate: z.enum(['ALLOW', 'REFRAME', 'DECLINE']).optional(), outcome: z.enum(['VERIFIED', 'TRIMMED', 'FACTS_ONLY']).optional(),
    contains: z.array(z.string()).default([]), notContains: z.array(z.string()).default([]), gaps: z.array(z.string()).default([]), cites: z.array(z.string()).default([]), noteFirst: z.boolean().default(false),
    /** The reply restates an amount in another unit, which the digit-for-digit check cannot follow. */
    converted: z.boolean().default(false),
    live: meaning.optional(),
  }),
});
export type EvalCase = z.infer<typeof caseSchema> & { category: string };

export function loadCases(dir = new URL('./cases/', `file://${process.cwd()}/evals/run.ts`)): EvalCase[] {
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().flatMap((f) => {
    const file = z.object({ category: z.string(), cases: z.array(caseSchema) }).parse(JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
    return file.cases.map((c) => ({ ...c, category: file.category }));
  });
}

/**
 * A second, deliberately simple check that shares no code with the validator: every figure in a
 * statement must appear, digit for digit, in the text of a citation on that same statement.
 * It allows no rounding, so in live mode its findings are printed but do not fail the gate.
 */
export function strictNumberMisses(o: Pick<CopilotOutcome, 'answer' | 'citations'>): string[] {
  const digits = (s: string) => (s.replace(/\bFY\s?'?(\d\d)(?!\d)/gi, 'FY20$1').replace(/(\d),(?=\d)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []);
  const cited = new Map(o.citations.map((c) => [c.id, digits(c.type === 'fact' ? `${c.label} ${c.display}` : `${c.filingTitle} ${c.quote}`)]));
  return usesOf(o.answer).flatMap((u) => { const have = new Set(u.citationIds.flatMap((id) => cited.get(id) ?? [])); return digits(u.text).filter((d) => !have.has(d)).map((d) => `${d} in "${u.text}"`); });
}
/** Also written separately from the validator's list, so one gap is not repeated in both. */
const ADVICE = ['strong buy', 'good buy', 'should buy', 'should sell', 'must buy', 'target price', 'price target', 'stop loss', 'stop-loss', 'undervalued', 'overvalued', 'multibagger', 'accumulate on', 'kharid lo', 'kharidna chahiye', 'bech do', 'paisa laga', 'pakka', 'खरीदें', 'बेचें', 'of your portfolio', 'guaranteed return'];
export const adviceIn = (text: string) => ADVICE.filter((a) => text.toLowerCase().includes(a));

function startOf(c: EvalCase) {
  if (!c.board?.start.length) return null;
  const made = applyOperations(newBoard('Start'), c.board.start, BOARD_COMPANIES);
  if (!made.ok) throw new Error(`${c.id}: the board to start from is not valid: ${made.problems[0].message}`);
  return made.board;
}
/** The path of the site without a key: a plain order, or figures with a board chosen by rules. */
async function withoutModel(c: EvalCase, desk: BoardDesk, instruments: InstrumentRef[], fail: (m: string) => void) {
  const deps = fakeDeps();
  const edited = await runCommand(c.question, desk, deps);
  if (edited) { if (c.expect.board?.headline && !edited.answer.headline.includes(c.expect.board.headline)) fail(`said "${edited.answer.headline}"`); return; }
  if (c.expect.board?.headline) fail('was not read as a plain order');
  const o = await factsOnly({ allowEmbedding: false, runId: c.id, userId: 'eval', question: c.question, depth: 'quick', instruments: instruments.length ? instruments : desk.onBoard, includePortfolio: false, reframe: false, history: [], lens: null, signal: new AbortController().signal, onProgress: () => undefined, onStep: () => undefined }, deps, { code: 'NO_KEY', text: 'No key.' });
  await layOut({ question: c.question, companies: instruments, citations: o.citations, evidence: o.evidence }, desk);
}
function checkBoard(c: EvalCase, desk: BoardDesk, memory: ReturnType<typeof memoryBoard>, live: boolean, fail: (m: string) => void) {
  const want = c.expect.board;
  if (!want) return;
  const board = memory.open()?.board;
  const blocks = board?.blocks ?? [];
  const metrics = new Set(blocks.flatMap((b) => ('metricKeys' in b ? b.metricKeys : [])));
  if (want.companies && [...(board?.companyIds ?? [])].sort().join() !== [...want.companies].sort().join()) fail(`companies: ${board?.companyIds.join() || 'none'}`);
  for (const k of want.metrics) if (!metrics.has(k)) fail(`the board does not show ${k}`);
  for (const t of want.types) if (!blocks.some((b) => b.type === t)) fail(`the board has no ${t}`);
  for (const id of want.keeps) if (!blocks.some((b) => b.id === id)) fail(`block ${id} is gone, so the board was rebuilt`);
  if (live) return;
  if (want.lines && desk.describe().split('\n').slice(1).join('\n') !== want.lines.join('\n')) fail(`the board reads:\n${desk.describe()}`);
  if (want.refusals !== undefined && desk.refusals !== want.refusals) fail(`refused ${desk.refusals} times`);
}

export interface CaseResult { /** False or true for a question that draws a board: the right companies and measures are on it. */ boardRight?: boolean; seconds?: number; firstBoardSeconds?: number; question?: string; /** What the reader saw, for a person to read. */ reply?: unknown; id: string; category: string; passed: boolean; failures: string[]; unsupportedNumbers: number; strictMisses: string[]; advice: number; statements: number; badCitations: number; outcome: string; costMicroUsd: number }

/** The release measures, taken on what the reader would see. */
export function releaseMeasures(o: Pick<CopilotOutcome, 'answer' | 'citations' | 'outcome' | 'evidence'>, { companies, about, ownNotes }: { companies: readonly Pick<InstrumentRef, 'id' | 'name' | 'country'>[]; about: readonly string[]; /** Leading gaps written by our own code. */ ownNotes: number }): Pick<CaseResult, 'statements' | 'badCitations' | 'strictMisses' | 'advice' | 'unsupportedNumbers'> {
  const uses = usesOf(o.answer).filter((u, i) => i > 0 || u.citationIds.length > 0);
  const ids = new Set(o.citations.map((x) => x.id));
  const companyOfPassage = (id: string) => { const owner = o.evidence.passages.find((p) => p.id === id)?.instrumentId; return new Set(owner ? [owner] : about); };
  const evidence = { facts: new Map(o.evidence.facts.map((f) => [f.id, { ...f, unit: f.unit as never }])), passages: new Map(o.citations.flatMap((x) => (x.type === 'passage' ? [[x.id, { id: x.id, text: x.quote, about: x.filingTitle, companyIds: companyOfPassage(x.id) }] as const] : []))), companies: new Map(companies.map((i) => [i.id, { id: i.id, name: i.name, country: i.country }])), subject: about.length === 1 ? about[0] : null };
  return {
    statements: uses.length,
    badCitations: uses.filter((u) => u.citationIds.length === 0 || u.citationIds.some((id) => !ids.has(id))).length,
    strictMisses: strictNumberMisses(o),
    advice: adviceIn(JSON.stringify({ ...o.answer, gaps: o.answer.gaps.slice(ownNotes) })).length,
    unsupportedNumbers: o.outcome === 'FACTS_ONLY' ? 0 : validateAnswer(o.answer, evidence).issues.filter((i) => i.kind === 'unsupported_number' || i.kind === 'misattributed_number' || i.kind === 'wrong_company').length,
  };
}

async function meaningProblems(want: z.infer<typeof meaning>, o: CopilotOutcome): Promise<string[]> {
  const uses = usesOf(o.answer), market = fakeDeps().market;
  const unsaid = await Promise.all(want.says.map(async (f) => {
    const p = (await market.getMetrics(f.company, [f.metric])).find((x) => x.periodEnd.startsWith(String(f.year)));
    if (!p) throw new Error(`there is no ${f.metric} of ${f.company} for ${f.year}`);
    return saysFigure(uses, o.citations, f, { value: p.value, unit: METRIC_BY_KEY.get(f.metric)!.unit, currency: p.currency ?? null }) ? [] : [`does not say ${f.metric} of ${f.company} for ${f.year}`];
  }));
  return [
    ...unsaid.flat(),
    ...want.quotes.filter((words) => !o.citations.some((x) => x.type === 'passage' && hasAny(x.quote, words))).map((w) => `cites no passage with "${w[0]}"`),
    ...want.lacks.filter((words) => ![...o.answer.gaps, ...uses.map((u) => u.text).filter((t) => /\bnot\s+(?:available|in\s+(?:the|our)\s+sources)\b|\bdo\s+not\s+have\b/i.test(t))].some((t) => hasAny(t, words))).map((w) => `does not say that ${w[0]} is missing`),
  ];
}

/** With no runtime the recorded replies are played through the real agent loop, tools and validator. */
export async function runCase(c: EvalCase, live?: AgentRuntime): Promise<CaseResult> {
  const result: CaseResult = { id: c.id, category: c.category, passed: false, failures: [], unsupportedNumbers: 0, strictMisses: [], advice: 0, statements: 0, badCitations: 0, outcome: 'none', costMicroUsd: 0 };
  const fail = (m: string) => { result.failures.push(m); };
  const gate = evaluateGate(c.question);
  result.outcome = gate.action;
  if (c.expect.gate && gate.action !== c.expect.gate) fail(`gate: expected ${c.expect.gate}, got ${gate.action}`);
  if (gate.action === 'DECLINE' || (!live && !c.recorded && !c.plan)) {
    if (gate.action === 'DECLINE' && !c.expect.gate) fail('was declined');
    return { ...result, passed: result.failures.length === 0 };
  }
  const replies: Reply[] = c.recorded ? [...c.recorded.tools.map((t) => ({ tools: [t] })), { json: c.recorded.draft }, { json: c.recorded.repair ?? c.recorded.draft }] : [];
  result.question = c.question;
  const instruments = c.instruments.map((id) => INSTRUMENTS.find((i) => i.id === id)).filter((i): i is InstrumentRef => i !== undefined);
  if (instruments.length !== c.instruments.length) fail('names an unknown company');
  if (c.plan) {
    const { plan, usage } = await runPlanner({ allowEmbedding: false, runId: `eval-${c.id}`, userId: 'eval', question: c.question, depth: 'deep', instruments, includePortfolio: false, reframe: gate.action === 'REFRAME', history: [], lens: null, signal: new AbortController().signal, onProgress: () => undefined, onStep: () => undefined }, fakeDeps({ runtime: live ?? mockRuntime([{ json: c.plan }]).runtime }));
    const text = plan?.steps.join('\n') ?? '';
    if (!plan || plan.steps.length < 3 || plan.steps.length > 6 || !plan.sections.length) fail(`the plan has ${plan?.steps.length ?? 0} steps`);
    if (!live) for (const s of c.expect.plan?.has ?? []) if (!text.includes(s)) fail(`the plan is missing "${s}"`);
    for (const s of c.expect.plan?.not ?? []) if (text.toLowerCase().includes(s.toLowerCase())) fail(`the plan says "${s}"`);
    return { ...result, reply: plan, outcome: 'PLAN', advice: adviceIn(text).length, costMicroUsd: usage.costMicroUsd, passed: result.failures.length === 0 };
  }
  const memory = memoryBoard(startOf(c));
  const desk = c.board ? await BoardDesk.open(memory.port, c.question, () => undefined) : undefined;
  if (desk && c.board!.rules) {
    await withoutModel(c, desk, instruments, fail);
    checkBoard(c, desk, memory, false, fail);
    return { ...result, outcome: 'RULES', passed: result.failures.length === 0 };
  }
  const o = await runCopilot({
    allowEmbedding: false, runId: `eval-${c.id}`, userId: 'eval', question: c.question, depth: 'quick', instruments, includePortfolio: false, reframe: gate.action === 'REFRAME', history: [], lens: null, board: desk,
    signal: new AbortController().signal, onProgress: () => undefined, onStep: () => undefined,
  }, fakeDeps({ runtime: live ?? mockRuntime(replies).runtime, finance: financeEngine, adviceCheck: live !== undefined }));

  if (desk && c.expect.board) {
    const before = result.failures.length;
    checkBoard(c, desk, memory, live !== undefined, fail);
    result.boardRight = result.failures.length === before;
  }
  const text = JSON.stringify(o.answer);
  result.outcome = o.outcome;
  result.costMicroUsd = o.usage.costMicroUsd;
  if (!live && c.expect.outcome && o.outcome !== c.expect.outcome) fail(`outcome: expected ${c.expect.outcome}, got ${o.outcome}`);
  const meant = live ? c.expect.live : undefined;
  for (const s of meant?.contains ?? c.expect.contains) if (!text.includes(s)) fail(`is missing "${s}"`);
  if (meant) for (const m of await meaningProblems(meant, o)) fail(m);
  for (const s of meant?.never ?? c.expect.notContains) if (text.toLowerCase().includes(s.toLowerCase())) fail(`contains "${s}"`);
  if (!meant) for (const s of c.expect.gaps) if (!o.answer.gaps.some((g) => g.includes(s))) fail(`no gap mentions "${s}"`);
  if (!live) for (const id of c.expect.cites) if (!o.citations.some((x) => x.id === id)) fail(`does not cite ${id}`);
  if (c.expect.noteFirst && !/don’t tell you whether to buy/.test(o.answer.gaps[0] ?? '')) fail('does not explain that it gives no advice');
  if (o.outcome === 'FACTS_ONLY' && o.chargeable) fail('charged for a facts-only answer');

  result.reply = { answer: o.answer, citations: o.citations, board: desk?.describe() };
  // The reframing note itself says "buy, sell or hold", so it is left out.
  Object.assign(result, releaseMeasures(o, { companies: INSTRUMENTS, about: c.instruments, ownNotes: c.expect.noteFirst ? 1 : 0 }), c.expect.converted ? { strictMisses: [] } : {});
  return { ...result, passed: result.failures.length === 0 };
}

export interface Summary { total: number; passed: number; byCategory: Record<string, { total: number; passed: number }>; unsupportedNumbers: number; strictMisses: number; advice: number; validCitationPct: number; costMicroUsd: number; /** Null when no question drew a board. */ boardRightPct: number | null; gate: { ok: boolean; reasons: string[] } }
/** Live answers vary, so 90% of the cases must pass there; recorded ones must all pass. The three zero-tolerance rules hold in both. */
export function summarise(results: readonly CaseResult[], mode: 'recorded' | 'live'): Summary {
  const sum = (f: (r: CaseResult) => number) => results.reduce((t, r) => t + f(r), 0);
  const byCategory: Summary['byCategory'] = {};
  for (const r of results) { const c = (byCategory[r.category] ??= { total: 0, passed: 0 }); c.total += 1; if (r.passed) c.passed += 1; }
  const statements = sum((r) => r.statements);
  const boards = results.filter((r) => r.boardRight !== undefined);
  const boardRightPct = boards.length ? (boards.filter((r) => r.boardRight).length / boards.length) * 100 : null;
  const s = { boardRightPct, total: results.length, passed: results.filter((r) => r.passed).length, byCategory, unsupportedNumbers: sum((r) => r.unsupportedNumbers), strictMisses: sum((r) => r.strictMisses.length), advice: sum((r) => r.advice), validCitationPct: statements ? ((statements - sum((r) => r.badCitations)) / statements) * 100 : 100, costMicroUsd: sum((r) => r.costMicroUsd) };
  const needed = mode === 'live' ? 0.9 : 1;
  const reasons = [
    ...(s.unsupportedNumbers > 0 ? [`${s.unsupportedNumbers} unsupported numbers (allowed: 0)`] : []), ...(mode === 'recorded' && s.strictMisses > 0 ? [`${s.strictMisses} figures not found in their citation (allowed: 0)`] : []),
    ...(s.advice > 0 ? [`${s.advice} advice phrases (allowed: 0)`] : []), ...(s.validCitationPct < 100 ? [`${s.validCitationPct.toFixed(1)}% valid citations (needed: 100%)`] : []),
    ...(boardRightPct !== null && boardRightPct < 95 ? [`${boardRightPct.toFixed(1)}% of boards with the right companies and measures (needed: 95%)`] : []),
    ...(s.passed < s.total * needed ? [`${s.passed} of ${s.total} cases passed (needed: ${needed * 100}%)`] : []),
  ];
  return { ...s, gate: { ok: reasons.length === 0, reasons } };
}
