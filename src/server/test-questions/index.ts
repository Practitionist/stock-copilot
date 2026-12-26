import 'server-only';
import type { z } from 'zod';
import { messageContentSchema, type MessageContent } from '@/contracts';
import type { Prisma } from '@/generated/prisma/client';
import { audit } from '@/server/admin/audit';
import { factsOnly, runCopilot } from '@/server/ai/agents/copilot';
import type { CopilotInput } from '@/server/ai/agents/session';
import { answerWithoutAsking } from '@/server/ai/ask-first';
import { RESERVE_MICRO_USD, STALE_AFTER_MS } from '@/server/ai/config';
import { defaultDeps } from '@/server/ai/deps';
import { writeRun, type RunRef } from '@/server/ai/ownership';
import { aiPermission } from '@/server/ai/permission';
import { evaluateGate } from '@/server/ai/policy/gate';
import { asJson, declineMessage, toMessage } from '@/server/ai/messages';
import { StepRecorder } from '@/server/ai/steps';
import type { AiDeps } from '@/server/ai/types';
import { db } from '@/server/db';
import { lintLens } from '@/server/lenses/lint';
import { AppError } from '@/server/lib/errors';
import { requestContext } from '@/server/lib/log';
import type { judgeSchema, testQuestionSchema, Verdict } from './schemas';

/*
 * Questions staff write to judge the answers. They are company work, not customer data, so staff may read question and
 * answer here. What customers ask stays hidden from staff everywhere.
 */
type Answer = Extract<MessageContent, { type: 'answer' }>;
export interface TestQuestionView {
  id: string; question: string; mustCover: string; company: string; guide: string | null; guideId: string | null;
  /** Null until it has been run. */
  answer: Answer | null; answeredAt: string | null;
  /** The guide and version the answer was written with. */
  answeredWith: string | null;
  runId: string | null; running: boolean;
  verdict: Verdict | null; note: string | null;
  /** The last verdict given to an earlier answer, so an answer that got worse shows. */
  previousVerdict: Verdict | null; previousNote: string | null;
}
const include = { instrument: { select: { name: true } }, lens: { select: { title: true } } } as const;
type Row = Omit<Prisma.TestQuestionGetPayload<{ include: typeof include }>, 'answer'> & { answer?: Prisma.JsonValue };
const isRunning = (since: Date | null) => since !== null && Date.now() - since.getTime() < STALE_AFTER_MS;
function toView(q: Row): TestQuestionView {
  const { id, question, mustCover, answeredWith, runId, note, previousNote } = q;
  const saved = messageContentSchema.safeParse(q.answer);
  return {
    id, question, mustCover, answeredWith, runId, note, previousNote, company: q.instrument.name, guide: q.lens?.title ?? null, guideId: q.lensId, running: isRunning(q.runningSince), answeredAt: q.answeredAt?.toISOString() ?? null,
    answer: saved.success && saved.data.type === 'answer' ? saved.data : null, verdict: q.verdict as Verdict | null, previousVerdict: q.previousVerdict as Verdict | null,
  };
}
const missing = () => new AppError('NOT_FOUND', 'We could not find that test question.');
const target = (id: string) => `test_question:${id}`;

/** Newest first. The answers are long, so they come only when asked for. */
export async function listTestQuestions({ answers = false } = {}): Promise<TestQuestionView[]> {
  return (await db.testQuestion.findMany({ include, omit: { answer: !answers }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })).map(toView);
}
export async function getTestQuestion(id: string): Promise<TestQuestionView> {
  const row = await db.testQuestion.findUnique({ where: { id }, include });
  if (!row) throw missing();
  return toView(row);
}

export async function createTestQuestion(actorId: string, { sample, ...input }: z.infer<typeof testQuestionSchema>): Promise<{ id: string }> {
  const [company, lens] = await Promise.all([db.instrument.count({ where: { id: input.instrumentId } }), input.lensId ? db.lens.count({ where: { id: input.lensId } }) : 1]);
  if (!company) throw new AppError('INVALID_INPUT', 'That company is not in our list.');
  if (!lens) throw new AppError('INVALID_INPUT', 'We could not find that guide.');
  return db.$transaction(async (tx) => {
    const { id } = await tx.testQuestion.create({ data: input, select: { id: true } });
    await audit(tx, { actorId, action: 'test_question.created', target: target(id), meta: sample ? { sample } : {} });
    return { id };
  });
}

export async function deleteTestQuestion(actorId: string, id: string): Promise<{ deleted: true }> {
  await db.$transaction(async (tx) => {
    if (!(await tx.testQuestion.deleteMany({ where: { id } })).count) throw missing();
    await audit(tx, { actorId, action: 'test_question.deleted', target: target(id) });
  });
  return { deleted: true };
}

export async function judgeTestQuestion(actorId: string, id: string, { answeredAt, verdict, note }: z.infer<typeof judgeSchema>): Promise<TestQuestionView> {
  await db.$transaction(async (tx) => {
    const { count } = await tx.testQuestion.updateMany({ where: { id, answeredAt: new Date(answeredAt) }, data: { verdict, note: note || null } });
    if (!count) throw await tx.testQuestion.count({ where: { id } }) ? new AppError('CONFLICT', 'There is a newer answer. Reload the page and read it first.') : missing();
    await audit(tx, { actorId, action: 'test_question.judged', target: target(id), reason: note || undefined, meta: { verdict } });
  });
  return getTestQuestion(id);
}

/** The newest version, live or not, so a change can be tried before customers get it. The text rules hold for tests too. */
async function newestVersion(lensId: string) {
  const { versions: [version], ...lens } = await db.lens.findUniqueOrThrow({ where: { id: lensId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
  if (!version || lintLens(version.body, lens.title, lens.description).length) throw new AppError('CONFLICT', `The newest version of “${lens.title}” breaks the guide rules. Open the guide and check it to see why.`);
  return { slug: lens.slug, version: version.version, title: lens.title, body: version.body };
}

const STAFF_READER = 'staff-test'; // no such account, so nobody's own reports, holdings or reasons can be read
export interface RunOptions { deps?: AiDeps; /** Tests skip the key check. */ configured?: boolean }
/**
 * Asks the question the way a customer's quick answer is made: same policy, tools, checks and real company data. It makes
 * no conversation, board or usage charge, and its AI run belongs to nobody. Only the site's daily AI budget applies.
 */
export async function runTestQuestion(actorId: string, id: string, { deps = defaultDeps(), configured }: RunOptions = {}): Promise<TestQuestionView> {
  const q = await getTestQuestionRow(id);
  const [instrument, lens] = await Promise.all([deps.market.getInstrument(q.instrumentId), q.lensId ? newestVersion(q.lensId) : null]);
  if (!instrument) throw new AppError('CONFLICT', 'We no longer have this company.');
  const claim = new Date();
  const claimed = await db.testQuestion.updateMany({ where: { id, OR: [{ runningSince: null }, { runningSince: { lt: new Date(claim.getTime() - STALE_AFTER_MS) } }] }, data: { runningSince: claim } });
  if (!claimed.count) throw new AppError('CONFLICT', 'This question is being answered right now.');
  const release = () => db.testQuestion.updateMany({ where: { id, runningSince: claim }, data: { runningSince: null } });

  let ref: RunRef | null = null;
  let steps: StepRecorder | null = null;
  try {
    const run = await db.aiRun.create({ data: { kind: 'QUICK_ANSWER', status: 'RUNNING', instrumentId: instrument.id, input: { testQuestion: id, lens: lens ? `${lens.slug}@${lens.version}` : null }, requestId: requestContext.getStore()?.requestId } });
    ref = { id: run.id, userId: null };
    steps = new StepRecorder(ref);
    const { message, record } = await answer({ question: q.question, instrument, lens, runId: run.id, steps, deps, configured });
    await steps.flush();
    await db.$transaction(async (tx) => {
      await writeRun({ id: run.id, userId: null }, { ...record, latencyMs: Date.now() - claim.getTime(), finishedAt: new Date() }, { tx });
      // In one statement, so a verdict given while the model was writing is moved aside and not lost.
      await tx.$executeRaw`
        UPDATE test_questions SET answer = ${JSON.stringify(message)}::jsonb, answered_at = ${new Date()}, answered_with = ${lens ? `${lens.title}, version ${lens.version}` : null}, run_id = ${run.id}, running_since = NULL,
          previous_verdict = coalesce(verdict, previous_verdict), previous_note = CASE WHEN verdict IS NULL THEN previous_note ELSE note END, verdict = NULL, note = NULL
        WHERE id = ${id} AND running_since = ${claim}`;
      await audit(tx, { actorId, action: 'test_question.run', target: target(id), meta: { outcome: message.outcome, run: run.id } });
    });
  } catch (error) {
    await Promise.all([
      release(), steps?.flush(),
      // Money already spent on models still counts towards the budget.
      ref ? writeRun(ref, { status: 'FAILED', error: error instanceof AppError ? error.code : error instanceof Error ? error.name : 'unknown', costMicroUsd: steps?.costMicroUsd ?? 0, finishedAt: new Date() }, { onlyOpen: true }) : null,
    ]);
    throw error;
  }
  return getTestQuestion(id);
}

async function getTestQuestionRow(id: string) {
  const row = await db.testQuestion.findUnique({ where: { id }, select: { question: true, instrumentId: true, lensId: true } });
  if (!row) throw missing();
  return row;
}

async function answer({ question, instrument, lens, runId, steps, deps, configured }: { question: string; instrument: CopilotInput['instruments'][number]; lens: CopilotInput['lens']; runId: string; steps: StepRecorder; deps: AiDeps; configured?: boolean }): Promise<{ message: Answer; record: Prisma.AiRunUpdateManyMutationInput }> {
  const gate = evaluateGate(question);
  if (gate.action === 'DECLINE') return { message: declineMessage(gate), record: { status: 'DECLINED', validation: { outcome: 'DECLINED', reason: gate.topic } } };
  const permission = await aiPermission({ userId: null, runId, reserveMicroUsd: RESERVE_MICRO_USD.quick, configured });
  if (!permission.ok && permission.reason === 'budget') throw new AppError('UNAVAILABLE', 'Today’s limit for AI work has been reached. Earlier answers were kept. Try again tomorrow.');
  const input: CopilotInput = {
    allowEmbedding: permission.ok, runId, userId: STAFF_READER, question, depth: 'quick', instruments: [instrument], includePortfolio: false, reframe: gate.action === 'REFRAME',
    history: [], lens, signal: new AbortController().signal, onStep: steps.add, onProgress: () => undefined,
  };
  const plain = permission.ok ? await answerWithoutAsking(input, deps, [instrument]) : null;
  const outcome = plain ?? (permission.ok ? await runCopilot(input, deps) : await factsOnly(input, deps, { code: permission.code, text: `${permission.text} Until then a customer gets the figures and passages below.` }));
  return {
    message: toMessage(outcome, false, null),
    record: { status: outcome.outcome === 'TRIMMED' ? 'TRIMMED' : 'SUCCEEDED', error: outcome.validation.reason, modelId: outcome.modelId, promptRefs: asJson(outcome.prompts), ...outcome.usage, evidence: asJson(outcome.evidence), validation: asJson(outcome.validation) },
  };
}
