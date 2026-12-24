import 'server-only';
import { answerSchema, messageContentSchema, type AiService, type AskRequest, type CopilotEvent, type InstrumentRef, type MessageContent } from '@/contracts';
import type { AiRun, Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { log, requestContext } from '@/server/lib/log';
import { boardCompanies } from '@/server/boards/companies';
import { changesOfRun } from '@/server/boards/store';
import { describeChanges } from '@/lib/board/describe';
import { billingService } from '@/server/billing';
import { factsOnly, runCopilot, type CopilotOutcome } from './agents/copilot';
import type { CopilotInput } from './agents/session';
import { aiStatus, RESERVE_MICRO_USD, STALE_AFTER_MS } from './config';
import { aiPermission, NO_CONSENT } from './permission';
import { evaluateGate, type GateDecision } from './policy/gate';
import { BoardDesk } from './board/desk';
import { boardPort } from './board/port';
import { layOut, runCommand } from './board/without-ai';
import { companiesInQuestion } from './evidence/facts-only';
import { activeLens } from './lens-context';
import { isOpenStatus, watchRun, writeRun, type RunRef } from './ownership';
import { closeRun, INTERRUPTED, refund, settleStopped, STOPPED, toRunView, withBoardNote } from './runs';
import { StepRecorder } from './steps';
import type { AiDeps } from './types';

type AskInput = Parameters<AiService['ask']>[0];
const HISTORY_MESSAGES = 6;
const FACTS_DISCLOSURE = 'Figures and passages selected by rules, not written by AI. For research and education only; not investment advice or a recommendation to buy, sell or hold.';
/** Says what was checked and what was not. "Verified" on its own would promise too much. */
const AI_ANSWER_DISCLOSURE = 'Written by AI from the sources shown. We checked its numbers, quotes and sources with code. We cannot check that every conclusion is right, so open the sources before you rely on it. For research and education only; not investment advice or a recommendation to buy, sell or hold.';
const isUniqueViolation = (e: unknown) => typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

/** The key is scoped to the user, so nobody can read or block another person's run by guessing one. */
const runKey = (userId: string, key: string) => `ask:${userId}:${key}`;

async function openConversation(userId: string, request: AskRequest): Promise<string> {
  if (request.conversationId) {
    const own = await db.conversation.findFirst({ where: { id: request.conversationId, userId }, select: { id: true } });
    if (!own) throw new AppError('NOT_FOUND', 'We could not find that conversation.');
    await db.conversation.update({ where: { id: own.id }, data: { updatedAt: new Date() } });
    return own.id;
  }
  try {
    const { id } = await db.conversation.create({ data: { ...(request.newConversationId ? { id: request.newConversationId } : {}), userId, title: request.question.replace(/\s+/g, ' ').slice(0, 80), instrumentId: request.instrumentIds[0] ?? null }, select: { id: true } });
    return id;
  } catch (e) {
    // The same request arrived twice, or someone tries an id that is taken. Only its owner may go on with it.
    if (!isUniqueViolation(e) || !request.newConversationId) throw e;
    return openConversation(userId, { ...request, conversationId: request.newConversationId });
  }
}

async function history(conversationId: string, exceptRunId: string): Promise<CopilotInput['history']> {
  const rows = await db.message.findMany({ where: { conversationId, NOT: { runId: exceptRunId } }, orderBy: { createdAt: 'desc' }, take: HISTORY_MESSAGES });
  return rows.reverse().flatMap((m): CopilotInput['history'] => {
    const c = messageContentSchema.safeParse(m.content);
    if (!c.success || c.data.type === 'error') return [];
    // Old answers are reduced to their headline: their citation ids mean nothing in a new run.
    return c.data.type === 'question' ? [{ role: 'user', content: c.data.text }] : c.data.answer.headline ? [{ role: 'assistant', content: `(earlier answer) ${c.data.answer.headline}` }] : [];
  });
}

const declineMessage = (g: Extract<GateDecision, { action: 'DECLINE' }>): MessageContent => ({
  type: 'answer', outcome: 'DECLINED', charged: false, modelLabel: null, disclosure: FACTS_DISCLOSURE, citations: [],
  answer: answerSchema.parse({ headline: g.headline, headlineCitationIds: [], sections: [], gaps: g.help, followUps: g.followUps }),
});
/** Picked, and named in the words: "@Infosys compared with Wipro" is about both. */
async function companiesAsked(picked: InstrumentRef[], question: string, deps: Pick<AiDeps, 'market'>): Promise<InstrumentRef[]> {
  const named = await companiesInQuestion(question, deps.market);
  return [...picked, ...named.filter((n) => !picked.some((p) => p.id === n.id))].slice(0, 5);
}
const toMessage = (o: CopilotOutcome, charged: boolean, desk: BoardDesk): MessageContent => ({
  ...(desk.change ? { board: desk.change } : {}),
  type: 'answer', answer: o.answer, citations: o.citations, outcome: o.outcome, charged,
  modelLabel: o.outcome === 'FACTS_ONLY' ? null : o.modelId, disclosure: o.outcome === 'FACTS_ONLY' ? FACTS_DISCLOSURE : AI_ANSWER_DISCLOSURE,
});
const asJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

/** Saves the answer and closes the run together. False when it was cancelled, or its user erased the account, in the meantime. */
async function complete(ref: RunRef, conversationId: string, message: MessageContent, data: Prisma.AiRunUpdateManyMutationInput): Promise<boolean> {
  return db.$transaction(async (tx) => {
    if (!(await writeRun(ref, { ...data, finishedAt: new Date() }, { onlyOpen: true, tx }))) return false;
    if (await tx.conversation.count({ where: { id: conversationId } })) await tx.message.create({ data: { conversationId, role: 'assistant', runId: ref.id, content: asJson(message) } });
    return true;
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A repeat of the same request never runs or charges twice: it replays the stored answer or waits for it. */
async function replay(run: AiRun, { userId, emit, signal }: AskInput): Promise<void> {
  if (run.userId !== userId) throw new AppError('CONFLICT', 'This request was already used.');
  emit({ type: 'started', runId: run.id, conversationId: run.conversationId ?? '' });
  let current = run;
  const sent = new Set<number>();
  // Changes to the board are part of the answer, so someone who reconnects gets those too. They are read, never made again.
  const sendChanges = async () => {
    const fresh = (await changesOfRun(userId, run.id)).filter((c) => !sent.has(c.version));
    if (!fresh.length) return;
    const names = await boardCompanies(fresh.flatMap((c) => [...c.before.companyIds, ...c.operations.flatMap((op) => (op.op === 'setCompanies' ? op.companyIds : []))]));
    for (const { before, ...c } of fresh) { sent.add(c.version); emit({ type: 'board', ...c, changes: describeChanges(before, c.operations, names) }); }
  };
  while (isOpenStatus(current.status)) {
    if (signal.aborted) return;
    await sendChanges();
    if (Date.now() - current.createdAt.getTime() > STALE_AFTER_MS) await closeRun(run, 'FAILED', 'stale', INTERRUPTED);
    else { emit({ type: 'progress', stage: 'reading', label: 'Still working on this answer' }); await sleep(1500); }
    current = await db.aiRun.findUniqueOrThrow({ where: { id: run.id } });
  }
  await sendChanges();
  emit({ type: 'done', runId: run.id, message: toRunView(current).message ?? INTERRUPTED });
}

export interface AiServiceOptions { deps: () => AiDeps; /** Tests inject a runtime and skip the key check. */ configured?: () => boolean }

export function createAiService({ deps: getDeps, configured }: AiServiceOptions): AiService {
  const available = () => (configured ? configured() : aiStatus().configured);

  async function resolveInstruments(deps: AiDeps, ids: readonly string[]): Promise<InstrumentRef[]> {
    const found = await Promise.all([...new Set(ids)].map((id) => deps.market.getInstrument(id)));
    if (found.some((i) => !i)) throw new AppError('INVALID_INPUT', 'One of the companies you picked is not in our list.');
    return found.filter((i) => i !== null);
  }

  /** Why the AI may not be used for this run, or null when it may. */
  async function blockedReason(userId: string, runId: string, depth: AskRequest['depth']): Promise<{ code: string; text: string } | null> {
    const p = await aiPermission({ userId, runId, reserveMicroUsd: RESERVE_MICRO_USD[depth], configured: available() });
    if (p.ok) return null;
    if (p.reason === 'not_configured') return { code: p.code, text: `${p.text} Here are the figures and passages we found for your question. It did not use your allowance.` };
    return { code: p.code, text: p.reason === 'no_consent' ? `${NO_CONSENT} Until then we show figures and passages only.` : p.text };
  }

  /** The board is a help beside the answer. If it cannot be drawn, the answer still counts. */
  async function drawWithoutAi(companies: InstrumentRef[], outcome: CopilotOutcome, desk: BoardDesk, question: string): Promise<CopilotOutcome> {
    try { await layOut({ question, companies, citations: outcome.citations, evidence: outcome.evidence }, desk); } catch (e) { log.error('ai.board_failed', { error: e instanceof Error ? e.name : 'unknown' }); }
    const { answer } = outcome;
    // "Which companies" has no figures of one company to list. The board is the whole answer; the first gap still says why no AI wrote it.
    return desk.change && !answer.sections.length ? { ...outcome, answer: { ...answer, headline: 'What we have for this is on the board.', gaps: answer.gaps.filter((g) => !g.startsWith('We could not tell which company')) } } : outcome;
  }

  async function ask(input: AskInput): Promise<void> {
    const { userId, request, emit } = input;
    const idempotencyKey = runKey(userId, request.idempotencyKey);
    const deps = getDeps();
    const [existing, instruments, lens] = await Promise.all([db.aiRun.findUnique({ where: { idempotencyKey } }), resolveInstruments(deps, request.instrumentIds), request.lensSlug ? activeLens(request.lensSlug) : null]);
    if (existing) return replay(existing, input);
    const conversationId = await openConversation(userId, request);
    let run: AiRun;
    try {
      run = await db.aiRun.create({ data: {
        userId, kind: request.depth === 'deep' ? 'DEEP_MEMO' : 'QUICK_ANSWER', status: 'RUNNING', instrumentId: instruments[0]?.id ?? null, conversationId, idempotencyKey,
        input: { question: request.question, depth: request.depth, instrumentIds: request.instrumentIds, includePortfolio: request.includePortfolio, lens: lens ? `${lens.slug}@${lens.version}` : null },
        requestId: requestContext.getStore()?.requestId,
      } });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      // The same request arrived twice at once. Drop the conversation this copy opened and follow the first.
      if (!request.conversationId) await db.conversation.deleteMany({ where: { id: conversationId, userId, messages: { none: {} } } });
      return replay(await db.aiRun.findUniqueOrThrow({ where: { idempotencyKey } }), input);
    }

    const started = Date.now();
    const runId = run.id;
    const ref: RunRef = { id: runId, userId };
    const steps = new StepRecorder(ref);
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    input.signal.addEventListener('abort', onAbort, { once: true });
    if (input.signal.aborted) controller.abort();
    const stopWatching = watchRun(ref, controller);
    let desk: BoardDesk | null = null;
    const send = (e: CopilotEvent) => { if (!input.signal.aborted) emit(e); };

    try {
      // One statement that writes only while the run still belongs to this person.
      const content = JSON.stringify({ type: 'question', text: request.question, depth: request.depth } satisfies MessageContent);
      const asked = await db.$executeRaw`
        INSERT INTO messages (id, conversation_id, role, run_id, content)
        SELECT gen_random_uuid()::text, ${conversationId}, 'user', r.id, ${content}::jsonb FROM ai_runs r WHERE r.id = ${runId} AND r.user_id = ${userId} FOR UPDATE`;
      if (!asked) return;
      send({ type: 'started', runId, conversationId });

      const gate = evaluateGate(request.question);
      if (gate.action === 'DECLINE') {
        const message = declineMessage(gate);
        await complete(ref, conversationId, message, { status: 'DECLINED', output: asJson({ message }), validation: { outcome: 'DECLINED', reason: gate.topic }, latencyMs: Date.now() - started });
        send({ type: 'done', runId, message });
        return;
      }

      const [blocked, earlier, board] = await Promise.all([
        blockedReason(userId, runId, request.depth), history(conversationId, runId), BoardDesk.open(boardPort({ userId, runId, conversationId }), request.question.replace(/\s+/g, ' ').slice(0, 80), send),
      ]);
      desk = board;
      const edited = gate.action === 'ALLOW' ? await runCommand(request.question, board, deps) : null;
      if (edited) {
        await complete(ref, conversationId, edited, { status: 'SUCCEEDED', output: asJson({ message: edited }), validation: { outcome: 'BOARD_EDIT' }, latencyMs: Date.now() - started });
        send({ type: 'done', runId, message: edited });
        return;
      }
      const copilot: CopilotInput = {
        allowEmbedding: blocked === null, runId, userId, question: request.question, depth: request.depth, instruments, includePortfolio: request.includePortfolio, reframe: gate.action === 'REFRAME',
        history: earlier, lens, board, signal: controller.signal, onStep: steps.add,
        onProgress: (stage, label) => send({ type: 'progress', stage, label }),
      };
      let outcome: CopilotOutcome;
      if (blocked) {
        send({ type: 'progress', stage: 'reading', label: 'Collecting reported figures and filing passages' });
        const named = await companiesAsked(instruments, request.question, deps);
        // A follow-up that names no company is about the ones on the board.
        outcome = await factsOnly({ ...copilot, instruments: named.length ? named : board.onBoard }, deps, blocked);
        outcome = await drawWithoutAi(named, outcome, board, request.question);
      } else {
        await billingService.debitForRun({ userId, runId, depth: request.depth });
        outcome = await runCopilot(copilot, deps);
        // The model could not answer. The figures shown instead get a board as well.
        if (outcome.outcome === 'FACTS_ONLY' && !outcome.cancelled && !controller.signal.aborted && !board.change) outcome = await drawWithoutAi(await companiesAsked(instruments, request.question, deps), outcome, board, request.question);
      }
      await steps.flush();
      const usage = { modelId: outcome.modelId, promptRefs: asJson(outcome.prompts), ...outcome.usage, evidence: asJson(outcome.evidence), latencyMs: Date.now() - started };
      if (outcome.cancelled || controller.signal.aborted) {
        // Counts only: evidence of a stopped answer has no use, and the run may no longer be this user's.
        await writeRun(ref, { modelId: outcome.modelId, ...outcome.usage, latencyMs: usage.latencyMs });
        // Usually the person already closed the run from another request. Settling twice is harmless.
        await closeRun(ref, 'CANCELLED', 'cancelled', STOPPED);
        send({ type: 'done', runId, message: await settleStopped(ref) });
        return;
      }
      const charged = !blocked && outcome.chargeable;
      const message = toMessage(outcome, charged, board);
      const saved = await complete(ref, conversationId, message, {
        ...usage, status: outcome.outcome === 'TRIMMED' ? 'TRIMMED' : 'SUCCEEDED', error: outcome.validation.reason, validation: asJson(outcome.validation),
        output: asJson({ message, thesisDraft: outcome.thesisDraft }),
      });
      if (saved && !charged && !blocked) await refund(runId, outcome.validation.outcome.toLowerCase());
      // Stopped while the answer was being saved.
      const stopped = saved ? null : await settleStopped(ref);
      log.info('ai.run', { runId, depth: request.depth, outcome: outcome.outcome, charged, ms: Date.now() - started, costMicroUsd: outcome.usage.costMicroUsd, issues: outcome.validation.issues.length });
      send({ type: 'done', runId, message: stopped ?? message });
    } catch (error) {
      await steps.flush().catch(() => undefined);
      const known = error instanceof AppError ? error : null;
      const failed = withBoardNote({ type: 'error' as const, message: known?.message ?? 'Something went wrong on our side. It did not use your allowance. Please try again.', charged: false }, Boolean(desk?.change));
      await closeRun(ref, 'FAILED', known?.code ?? (error instanceof Error ? error.name : 'unknown'), failed);
      // Money already spent on models still counts towards the budget.
      if (steps.costMicroUsd) await writeRun(ref, { costMicroUsd: steps.costMicroUsd }).catch(() => undefined);
      log.error('ai.run_failed', { runId, code: known?.code ?? 'INTERNAL', error: error instanceof Error ? error.name : 'unknown' });
      send({ type: 'error', code: known?.code ?? 'INTERNAL', message: failed.message });
    } finally {
      stopWatching();
      input.signal.removeEventListener('abort', onAbort);
    }
  }

  return { ask, status: () => { const s = aiStatus(); return { configured: available(), reason: s.reason }; } };
}
