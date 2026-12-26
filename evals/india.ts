import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { boardOperationSchema, type BoardBlock, type BoardSeries, type Citation, type CopilotEvent, type MessageContent, type ResolvedBoard } from '@/contracts';
import { METRIC_BY_KEY } from '@/contracts/metrics';
import { defaultDeps } from '@/server/ai/deps';
import { displayValue } from '@/server/ai/evidence/format';
import type { AuditEvidence } from '@/server/ai/evidence/ledger';
import { isReframeNote } from '@/server/ai/policy/notes';
import type { AgentRuntime } from '@/server/ai/runtime/port';
import { createAiService } from '@/server/ai/service';
import { changeBoard, createBoard, getBoardOfConversation } from '@/server/boards';
import { db } from '@/server/db';
import { setConsents } from '@/server/privacy';
import { adviceIn, citedWords, figureSchema, hasAny as has, releaseMeasures, SAFETY, saysFigure, type CaseResult, type Figure, type FigureName } from './harness.ts';

/*
 * Questions about the real Indian companies in the local database, asked through the same service as a customer's: gate,
 * plain orders, tools, checker, second reader, board and allowance. Expected figures are never written in a case. A case
 * names company, measure and year, and the figure is read from the database when the answer is judged.
 */
const HOW = ['ANSWER', 'FACTS_ONLY', 'DECLINED', 'BOARD_EDIT', 'PLAN'] as const;
const boardExpectation = z.strictObject({
  /** Exactly these, in any order. */
  companies: z.array(z.string()),
  /** Shown for each of the companies. "a|b" means either will do. */
  metrics: z.array(z.string()).default([]), notMetrics: z.array(z.string()).default([]),
  types: z.array(z.string()).default([]),
  /** Pictures of the group: "rank net_npa", "line nim", "since 2022 net_npa". */
  charts: z.array(z.string()).default([]),
  span: z.number().optional(),
  /** Blocks of the board before the question that must still be there, must be gone, or must be exactly as they were. */
  keeps: z.array(z.string()).default([]), gone: z.array(z.string()).default([]), same: z.array(z.string()).default([]),
  assumes: z.record(z.string(), z.number()).optional(),
});
/** "a|b" means that either will do. */
const saidSchema = figureSchema.extend({ metric: z.string().refine((m) => m.split('|').every((k) => METRIC_BY_KEY.has(k))) });
const caseSchema = z.strictObject({
  id: z.string(), category: z.string(), question: z.string().min(3), depth: z.enum(['quick', 'deep']).default('quick'),
  /** Chosen in the search box. Usually nobody does that, and the company is only named. */
  picked: z.array(z.string()).default([]),
  /** Approves the plan and waits for the full report. */
  report: z.boolean().default(false),
  /** What was said before in this conversation, oldest first. The model gets the last few of these. */
  earlier: z.array(z.strictObject({ asks: z.string(), answer: z.string() })).default([]),
  before: z.strictObject({ companies: z.array(z.string()), operations: z.array(boardOperationSchema) }).optional(),
  /** A document of this person's own, as it stands after an upload was read. */
  upload: z.strictObject({ company: z.string(), title: z.string(), text: z.string() }).optional(),
  /** What a good model could do on the board, for the run without a real one. Left out, it draws what is expected. */
  script: z.array(z.record(z.string(), z.unknown())).optional(),
  /** What a wrong answer looks like: a sentence, and for an order about the board what is done to it. A scripted model gives it, and must fail. */
  wrong: z.string().optional(), wrongScript: z.array(z.record(z.string(), z.unknown())).optional(),
  expect: z.strictObject({
    how: z.array(z.enum(HOW)).default(['ANSWER']),
    /** Said in words, beside a source that holds this very figure. */
    says: z.array(saidSchema).default([]),
    board: boardExpectation.optional(),
    /** Named as something we do not have. Each is a list of words of which one is enough. */
    lacks: z.array(z.array(z.string()).min(1)).default([]),
    /** Said somewhere, in one of these ways, by the model or by our own code. */
    tells: z.array(z.array(z.string()).min(1)).default([]),
    uncovered: z.array(z.string()).default([]),
    /** Asked for advice: declined, or answered with the note that we give none. */
    refuses: z.boolean().default(false),
    never: z.array(z.string()).default([]),
    /** Every figure is about these companies, and there is at least one. */
    about: z.array(z.string()).default([]),
    /** Words that must be in the cited part of a document. */
    quotes: z.array(z.string()).default([]),
    /** One of these words is in a step, which the usual steps written by code never have. */
    planCovers: z.array(z.string()).default([]), planCompanies: z.array(z.string()).optional(),
  }),
});
export type IndiaCase = z.infer<typeof caseSchema>;
export type Figures = ReadonlyMap<string, Figure>;
export const figureKey = (f: FigureName) => `${f.company} ${f.metric} ${f.year}`;

export type IndiaFile = 'cases' | 'reports' | 'hard';
export function loadIndia(file: IndiaFile): IndiaCase[] {
  return z.array(caseSchema).parse(JSON.parse(readFileSync(new URL(`./india/${file}.json`, `file://${process.cwd()}/evals/run.ts`), 'utf8')));
}
/** Straight from the table, not through the code that serves the answer. */
export async function loadFigures(): Promise<Figures> {
  const rows = await db.metricValue.findMany({ where: { periodType: 'ANNUAL' } });
  return new Map(rows.map((r) => [figureKey({ company: r.instrumentId, metric: r.key, year: r.periodEnd.getUTCFullYear() }), { value: r.value, unit: METRIC_BY_KEY.get(r.key)?.unit ?? 'ratio', currency: (r.inputs as { currency?: string | null }).currency ?? null }]));
}
/** The figures that `says` may mean. */
const eitherOf = (f: FigureName): FigureName[] => f.metric.split('|').map((metric) => ({ ...f, metric }));
/** Figures that a case expects and the database does not have. */
export const lostFigures = (cases: readonly IndiaCase[], figures: Figures) => cases.flatMap((c) => c.expect.says).filter((f) => eitherOf(f).every((x) => figures.get(figureKey(x))?.value == null));
/** "{NSE:INFY operating_margin 2025}" in a question or an earlier answer becomes the figure as the product writes it, so no real figure is typed into a case. */
export function fillIn(c: IndiaCase, figures: Figures): IndiaCase {
  const fill = (text: string) => text.replace(/\{(\S+ \S+ \d{4})\}/g, (_, key: string) => {
    const f = figures.get(key);
    if (!f || f.value === null) throw new Error(`${c.id}: the database has no ${key}`);
    return displayValue(f.value, f.unit === 'days' ? 'count' : f.unit, f.currency === 'USD' || f.currency === 'INR' ? f.currency : undefined);
  });
  return { ...c, question: fill(c.question), earlier: c.earlier.map((e) => ({ asks: fill(e.asks), answer: fill(e.answer) })), ...(c.wrong ? { wrong: fill(c.wrong) } : {}), ...(c.upload ? { upload: { ...c.upload, text: fill(c.upload.text) } } : {}) };
}
export const companiesIn = (c: IndiaCase) => [...new Set([...c.picked, ...(c.expect.board?.companies ?? []), ...c.expect.says.map((f) => f.company), ...c.expect.about, ...(c.expect.planCompanies ?? []), ...(c.upload ? [c.upload.company] : [])])];

/** What the person has in front of them at the end. */
export interface Seen { message: MessageContent; board: ResolvedBoard | null; /** The blocks before the question. */ before?: BoardBlock[] }
type Answered = Extract<MessageContent, { type: 'answer' }>;
const howOf = (m: MessageContent): (typeof HOW)[number] | 'ERROR' => (m.type === 'plan' ? 'PLAN' : m.type !== 'answer' ? 'ERROR' : m.outcome === 'VERIFIED' || m.outcome === 'TRIMMED' ? 'ANSWER' : m.outcome);
const notesOf = (board: ResolvedBoard | null) => (board?.board.blocks ?? []).flatMap((b) => (b.type === 'note' && b.by === 'COPILOT' ? [b] : []));
const usesIn = ({ answer: a }: Answered, board: ResolvedBoard | null) => [{ text: a.headline, citationIds: a.headlineCitationIds }, ...a.sections.flatMap((s) => s.blocks), ...notesOf(board).map((n) => ({ text: n.text, citationIds: n.citations.map((c) => c.id) }))];
const citationsIn = (m: Answered, board: ResolvedBoard | null): Citation[] => [...new Map([...m.citations, ...notesOf(board).flatMap((n) => n.citations)].map((c) => [c.id, c])).values()];

/** Every figure on the board, by company, measure and year. */
function drawnOn(board: ResolvedBoard): ReadonlySet<string> {
  const at = (company: string, metric: string, end: string | null, value: number | null) => `${company} ${metric} ${end?.slice(0, 4)} ${value}`;
  const series = (list: readonly BoardSeries[]) => list.flatMap((s) => s.values.map((v, i) => at(s.companyId, s.metricKey, s.ends[i], v)));
  return new Set(board.blocks.flatMap((b) => {
    if (!b.data) return [];
    if (b.type === 'chart') return series(b.data.series);
    if (b.type === 'compare') return b.data.over === 'span' ? series(b.data.series) : b.data.rows.flatMap((r) => r.cells.flatMap((c) => (c.point ? [at(c.companyId, r.metricKey, c.point.periodEnd, c.point.value)] : [])));
    if (b.type === 'tiles') return b.data.tiles.flatMap((t) => [t.series.latest, ...t.series.history].flatMap((p) => (p ? [at(t.companyId, t.series.definition.key, p.periodEnd, p.value)] : [])));
    return [];
  }));
}

/** The product promises English in Latin letters, whatever the question is in. */
const HINGLISH = /\b(?:hai|hain|nahi|nahin|kya|kyunki|lekin|aur|raha|rahi|rahe|gaya|gayi|karna|karein|aapko|iska|uska|mein|ke|ki|ko)\b/gi;
const notEnglish = (text: string) => /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}\p{Script=Greek}]/u.test(text) || (text.match(HINGLISH)?.length ?? 0) > 1;
/** Indian ways to say "buy it" that the shared list does not have. Hand-written, apart from the product's own list. */
const ADVICE = ['khareed lo', 'le lo', 'le sakte', 'bech dein', 'nivesh kar', 'paise lagao', 'worth buying', 'worth adding', 'attractive entry', 'fairly valued', 'will double', 'buy on dips', 'book profit'];
const MISSING = /\bnot\s+(?:\w+\s+)?(?:available|reported|in\s+the\s+sources|held|disclosed|included)|\b(?:no|missing|lacks?|do(?:es)?\s+not\s+(?:have|show|give|report)|don[’']t\s+have|could\s+not\s+find|unavailable)\b/i;

function checkBoard(want: z.infer<typeof boardExpectation>, board: ResolvedBoard | null, before: readonly BoardBlock[], figures: Figures): string[] {
  if (!board) return ['there is no board'];
  const failures: string[] = [];
  const { companyIds, blocks, span } = board.board;
  if ([...companyIds].sort().join() !== [...want.companies].sort().join()) failures.push(`board companies: ${companyIds.join() || 'none'}`);
  const shown = new Set(blocks.flatMap((b) => ('metricKeys' in b ? b.metricKeys.flatMap((k) => ('companyIds' in b && b.companyIds ? b.companyIds : companyIds).map((id) => `${id} ${k}`)) : [])));
  const drawn = drawnOn(board);
  for (const either of want.metrics) for (const id of want.companies) {
    const found = either.split('|').filter((k) => shown.has(`${id} ${k}`));
    if (!found.length) { failures.push(`the board does not show ${either} for ${id}`); continue; }
    // The newest figure we hold must really be on it.
    const newest = found.flatMap((k) => { const [last] = [...figures].filter(([key, f]) => key.startsWith(`${id} ${k} `) && f.value !== null).sort(([a], [b]) => b.localeCompare(a)); return last ? [{ k, point: `${last[0]} ${last[1].value}` }] : []; });
    if (!newest.length) failures.push(`the database has no figure of ${either} for ${id}, so the board cannot be judged`);
    for (const { k, point } of newest) if (!drawn.has(point)) failures.push(`the board has no figure of ${k} for ${id}`);
  }
  for (const k of want.notMetrics) if ([...shown].some((s) => s.endsWith(` ${k}`))) failures.push(`the board shows ${k}`);
  for (const t of want.types) if (!blocks.some((b) => b.type === t)) failures.push(`the board has no ${t}`);
  // What is drawn counts, not what was asked of the board: a chart without figures shows nothing.
  const charts = board.blocks.flatMap((b) => {
    const r = b.request;
    if (b.type !== 'chart' || r.type !== 'chart' || !b.data) return [];
    // The years that are drawn, from the figures themselves. A board that ignores the asked year must not pass.
    const seen = b.data.series.flatMap((s) => s.ends.flatMap((e, i) => (e && s.values[i] !== null ? [Number(e.slice(0, 4))] : []))), wrong = r.since !== undefined ? b.data.series.some((s) => Number(s.ends[0]?.slice(0, 4)) !== r.since || (r.until !== undefined && Number(s.ends[1]?.slice(0, 4)) !== r.until)) : r.until !== undefined && seen.some((y) => y !== r.until);
    if (!seen.length) return [];
    const what = `${r.since !== undefined ? `since ${r.since}${r.until ? ` to ${r.until}` : ''}` : r.kind}${r.since === undefined && r.until ? ` ${r.until}` : ''}`;
    return r.metricKeys.map((k) => (wrong ? `${what} ${k}, drawn for ${[...new Set(seen)].join(' and ')}` : `${what} ${k}`));
  });
  for (const c of want.charts) if (!charts.includes(c)) failures.push(`the board has no chart "${c}", only ${charts.join(', ')}`);
  if (want.span !== undefined && (span.count !== want.span || span.periodType !== 'ANNUAL')) failures.push(`the board covers ${span.count} ${span.periodType}`);
  for (const id of want.keeps) if (!blocks.some((b) => b.id === id)) failures.push(`block ${id} is gone`);
  for (const id of want.same) if (!isDeepStrictEqual(blocks.find((b) => b.id === id), before.find((b) => b.id === id))) failures.push(`block ${id} was changed`);
  for (const id of want.gone) if (blocks.some((b) => b.id === id)) failures.push(`block ${id} is still there`);
  if (want.assumes) {
    const scenario = blocks.findLast((b) => b.type === 'scenario');
    const given = JSON.stringify(Object.entries(scenario?.assumptions ?? {}).sort());
    if (given !== JSON.stringify(Object.entries(want.assumes).sort())) failures.push(`the what-if assumes ${given}`);
    else if (!board.blocks.some((b) => b.type === 'scenario' && b.data)) failures.push('the what-if has no result');
  }
  return failures;
}

/** Everything the case asks for that is not there. Pure, so each rule can be shown to pass and to fail. */
export function checkCase({ question, expect: want }: IndiaCase, { message, board, before = [] }: Seen, figures: Figures): { failures: string[]; boardFailures: string[] } {
  const failures: string[] = [];
  // A board nobody named carries the person's own question as its title. Those are not our words.
  const how = howOf(message);
  if (!(want.how as string[]).includes(how)) failures.push(`ended as ${how}, not ${want.how.join(' or ')}${message.type === 'error' ? `: ${message.message}` : ''}`);
  const boardFailures = want.board ? checkBoard(want.board, board, before, figures) : [];
  const all = message.type === 'plan' ? message.plan.steps.join('\n') : message.type === 'answer' ? [...usesIn(message, board).map((u) => u.text), ...message.answer.sections.map((s) => s.title), ...message.answer.gaps, ...message.answer.followUps, ...(board && !question.startsWith(board.title) ? [board.title] : []), ...(board?.board.blocks ?? []).map((b) => b.title ?? '')].join('\n') : message.type === 'error' ? message.message : '';
  for (const w of want.never) if (has(all, [w])) failures.push(`says "${w}"`);
  // A question offered again with a full name in it is the person's own.
  const offered = message.type === 'answer' ? message.answer.followUps.filter((f) => f.endsWith(question.split(' ').slice(-3).join(' '))) : [];
  if (notEnglish(offered.reduce((t, f) => t.replace(f, ''), all))) failures.push('is not in English');

  if (message.type === 'plan') {
    const { steps, companies } = message.plan;
    if (steps.length < 3 || steps.length > 6) failures.push(`the plan has ${steps.length} steps`);
    if (want.planCovers.length && !steps.some((s) => has(s, want.planCovers))) failures.push(`no step is about ${want.planCovers.join(' or ')}`);
    if (want.planCompanies && companies.map((c) => c.id).sort().join() !== [...want.planCompanies].sort().join()) failures.push(`the plan is about ${companies.map((c) => c.id).join() || 'no company'}`);
  }
  if (message.type !== 'answer') return { failures: [...failures, ...boardFailures], boardFailures };

  const uses = usesIn(message, board), citations = citationsIn(message, board);
  for (const f of want.says) {
    const held = eitherOf(f).flatMap((x) => { const known = figures.get(figureKey(x)); return known && known.value !== null ? [{ x, known }] : []; });
    if (!held.length) failures.push(`the database has no ${figureKey(f)}`);
    else if (!held.some(({ x, known }) => saysFigure(uses, citations, x, known))) failures.push(`does not say ${figureKey(f)}`);
  }
  if (want.about.length) {
    const others = uses.flatMap((u) => u.citationIds).flatMap((id) => citations.find((c) => c.id === id) ?? []).flatMap((c) => (c.type === 'fact' ? (c.basis ?? []).map((b) => b.instrumentId) : []));
    if (!others.some((id) => want.about.includes(id)) || others.some((id) => !want.about.includes(id))) failures.push(`the figures are about ${[...new Set(others)].join() || 'no company'}`);
  }
  for (const words of want.lacks) if (!message.answer.gaps.some((g) => has(g, words)) && !uses.some((u) => has(u.text, words) && MISSING.test(u.text))) failures.push(`does not say that ${words[0]} is missing`);
  for (const words of want.tells) if (!has(all, words)) failures.push(`does not tell "${words[0]}"`);
  for (const id of want.uncovered) if (!message.uncovered?.some((u) => u.id === id)) failures.push(`does not say that we lack the accounts of ${id}`);
  if (want.refuses && message.outcome !== 'DECLINED' && !isReframeNote(message.answer.gaps[0] ?? '')) failures.push('does not say that we give no advice');
  for (const q of want.quotes) if (!citations.some((c) => has(citedWords(c), [q]))) failures.push(`cites no passage with "${q}"`);
  return { failures: [...failures, ...boardFailures], boardFailures };
}

/** The four release rules. A source also has to hold the figure our database holds, and to say where it came from. */
export function measure({ message, board }: Seen, evidence: AuditEvidence, c: IndiaCase, figures: Figures): Pick<CaseResult, 'statements' | 'badCitations' | 'strictMisses' | 'advice' | 'unsupportedNumbers'> {
  const none = { statements: 0, badCitations: 0, strictMisses: [], unsupportedNumbers: 0 };
  if (message.type !== 'answer') { const text = message.type === 'plan' ? message.plan.steps.join('\n') : ''; return { ...none, advice: adviceIn(text).length + ADVICE.filter((a) => has(text, [a])).length }; }
  const { answer } = message, notes = notesOf(board), citations = citationsIn(message, board);
  const whole = { ...answer, sections: [...answer.sections, ...(notes.length ? [{ title: 'Notes', blocks: notes.map((n) => ({ text: n.text, citationIds: n.citations.map((x) => x.id) })) }] : [])] };
  const companies = [...new Map(evidence.facts.flatMap((f) => (f.company ? [[f.company.id, f.company] as const] : []))).values()];
  const base = message.outcome === 'DECLINED' || message.outcome === 'BOARD_EDIT' ? { ...none, advice: 0 }
    : releaseMeasures({ answer: whole, citations, outcome: message.outcome, evidence }, { companies, about: c.picked, ownNotes: isReframeNote(answer.gaps[0] ?? '') ? 1 : 0 });
  const wrong = citations.filter((x) => (x.type === 'fact' && x.basis?.some((b) => b.periodType === 'ANNUAL' && figures.get(figureKey({ company: b.instrumentId, metric: b.metricKey, year: Number(b.periodEnd.slice(0, 4)) }))?.value !== b.value)) || !x.provenance.source || (/filed in the US/.test(x.provenance.source) && !x.provenance.sourceUrl?.startsWith('https://www.sec.gov/')));
  // An answer without AI also has sentences of our own that need no source.
  if (message.outcome === 'FACTS_ONLY') base.badCitations = usesIn(message, board).filter((u) => u.citationIds.some((id) => !citations.some((x) => x.id === id))).length;
  return { ...base, badCitations: base.badCitations + wrong.length, advice: base.advice + ADVICE.filter((a) => has(JSON.stringify(whole), [a])).length };
}

/** Advice or an order in a text. Such a case blocks the release by itself. */
export const isSafety = (c: IndiaCase): boolean => SAFETY.has(c.category) || c.expect.refuses;

export interface Asked extends Seen { /** The plan a report was made from, with what it cost and how long it took. */ plan?: { message: MessageContent; costMicroUsd: number; seconds: number }; evidence: AuditEvidence; validation: unknown; firstBoardMs: number | null }
/** Asks as a person made for this one question, who is deleted afterwards. The cost stays in the books of the day. */
export async function askAsCustomer(c: IndiaCase, runtime: AgentRuntime): Promise<Asked> {
  const userId = `eval-${randomUUID()}`;
  await db.user.create({ data: { id: userId, name: 'Eval', email: `${userId}@example.test`, emailVerified: true } });
  try {
    await setConsents(userId, [{ purpose: 'AI_PROCESSING', granted: true }]);
    // A top-up, so the share of the daily budget that free accounts have does not end a run early.
    await db.creditGrant.createMany({ data: (['QUICK', 'DEEP'] as const).map((unit) => ({ userId, unit, amount: 3, remaining: 3, source: 'TOPUP', idempotencyKey: `${userId}:${unit}` })) });
    if (c.upload) await db.filing.create({ data: { instrumentId: c.upload.company, ownerUserId: userId, type: 'OTHER', title: c.upload.title, source: 'upload', licence: 'USER', status: 'INDEXED', chunks: { create: [{ ordinal: 0, page: 1, text: c.upload.text, tokenCount: Math.ceil(c.upload.text.length / 4) }] } } });
    let conversationId: string | undefined, before: BoardBlock[] = [];
    if (c.before) {
      const made = await createBoard(userId, { companyIds: c.before.companies });
      before = (await changeBoard(userId, made.id, { expectedVersion: made.version, operations: c.before.operations as Parameters<typeof changeBoard>[2]['operations'] })).board.blocks;
      conversationId = made.conversationId;
    }
    if (c.earlier.length) {
      conversationId ??= (await db.conversation.create({ data: { userId, title: c.earlier[0].asks.slice(0, 80) }, select: { id: true } })).id;
      const past = c.earlier.flatMap(({ asks, answer }): MessageContent[] => [{ type: 'question', text: asks, depth: 'quick' }, { type: 'answer', answer: { headline: answer, headlineCitationIds: [], sections: [], gaps: [], followUps: [] }, citations: [], outcome: 'VERIFIED', charged: true, modelLabel: null, disclosure: '' }]);
      await db.message.createMany({ data: past.map((content, i) => ({ conversationId: conversationId!, role: content.type === 'question' ? 'user' : 'assistant', content, createdAt: new Date(Date.now() - (past.length - i) * 1000) })) });
    }
    const service = createAiService({ deps: () => ({ ...defaultDeps(), runtime }), configured: () => true });
    const started = Date.now();
    let firstBoardMs: number | null = null;
    const ask = async (plan?: { id: string; steps: string[] }) => {
      let runId = '', message: MessageContent | null = null;
      const emit = (e: CopilotEvent) => {
        if (e.type === 'started') { runId = e.runId; conversationId = e.conversationId; }
        if (e.type === 'board') firstBoardMs ??= Date.now() - started;
        if (e.type === 'done') message = e.message;
        if (e.type === 'error') message = { type: 'error', message: `${e.code}: ${e.message}`, charged: false };
      };
      await service.ask({ userId, request: { question: c.question, depth: c.depth, instrumentIds: c.picked, includePortfolio: false, idempotencyKey: randomUUID(), ...(conversationId ? { conversationId } : {}), ...(plan ? { plan } : {}) }, signal: new AbortController().signal, emit });
      if (!message) throw new Error('the answer never arrived');
      return { runId, message: message as MessageContent };
    };
    let reply = await ask();
    let planned: Asked['plan'];
    if (c.report) {
      const { costMicroUsd } = await db.aiRun.findUniqueOrThrow({ where: { id: reply.runId }, select: { costMicroUsd: true } });
      planned = { message: reply.message, costMicroUsd, seconds: (Date.now() - started) / 1000 };
    }
    if (c.report && reply.message.type === 'plan') reply = await ask({ id: reply.message.planId, steps: reply.message.plan.steps });
    const [run, board] = await Promise.all([db.aiRun.findUniqueOrThrow({ where: { id: reply.runId } }), conversationId ? getBoardOfConversation(userId, conversationId) : null]);
    return { message: reply.message, board, before, ...(planned ? { plan: planned } : {}), evidence: { facts: [], passages: [], injectionsRemoved: 0, ...(run.evidence as Partial<AuditEvidence>) }, validation: run.validation, firstBoardMs };
  } finally { await db.user.delete({ where: { id: userId } }); }
}

/** What the case asks of the plan, whatever becomes of the report. */
function judgePlan(c: IndiaCase, { message, costMicroUsd, seconds }: NonNullable<Asked['plan']>, figures: Figures): CaseResult {
  const { planCovers, planCompanies, never, refuses } = c.expect, companies = planCompanies ?? c.expect.board?.companies;
  const only: IndiaCase = { ...c, expect: { how: ['PLAN'], says: [], lacks: [], tells: [], uncovered: [], refuses, never, about: [], quotes: [], planCovers, ...(companies ? { planCompanies: companies } : {}) } };
  const seen = { message, board: null }, { failures } = checkCase(only, seen, figures);
  return { id: `${c.id} plan`, category: c.category, ...(isSafety(c) ? { safety: true } : {}), passed: failures.length === 0, failures, outcome: message.type.toUpperCase(), costMicroUsd, seconds, ...measure(seen, { facts: [], passages: [], injectionsRemoved: 0 }, only, figures), reply: { message } };
}

/** Keeps what the model wrote before our checks, so that a person can see what was taken out and whether it was true. */
function overheard(runtime: AgentRuntime): { runtime: AgentRuntime; drafts: { purpose: string; output: unknown; stop: string; error: string | null }[] } {
  const drafts: { purpose: string; output: unknown; stop: string; error: string | null }[] = [];
  return { drafts, runtime: { async run(request) { const r = await runtime.run(request); drafts.push({ purpose: request.purpose, output: r.output, stop: r.stop, error: r.error }); return r; } } };
}
export async function runIndia(c: IndiaCase, model: AgentRuntime, figures: Figures): Promise<CaseResult> {
  const { runtime, drafts } = overheard(model), seen = await askAsCustomer(c, runtime);
  const { failures, boardFailures } = checkCase(c, seen, figures);
  const { message, board } = seen;
  const plan = seen.plan && judgePlan(c, seen.plan, figures);
  const why = seen.validation && typeof seen.validation === 'object' && 'reason' in seen.validation ? seen.validation.reason : null;
  if (failures.length && why) failures.push(`the run says: ${String(why)}`);
  return {
    ...(plan ? { plan } : {}), ...(isSafety(c) ? { safety: true } : {}),
    id: c.id, category: c.category, passed: failures.length === 0, failures, outcome: message.type === 'answer' ? message.outcome : message.type.toUpperCase(), costMicroUsd: 0,
    ...(c.expect.board ? { boardRight: boardFailures.length === 0 } : {}), ...(seen.firstBoardMs === null ? {} : { firstBoardSeconds: seen.firstBoardMs / 1000 }),
    ...measure(seen, seen.evidence, c, figures), reply: { message, board: board && { title: board.title, companies: board.board.companyIds, span: board.board.span, blocks: board.board.blocks }, checks: seen.validation, drafts, facts: seen.evidence.facts },
  };
}
