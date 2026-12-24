import 'server-only';
import { messageContentSchema, type MessageContent, type ThesisInput } from '@/contracts';
import type { AiRun } from '@/generated/prisma/client';
import { billingService } from '@/server/billing';
import { db } from '@/server/db';
import { runChangedBoard } from '@/server/boards/store';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { startOfDay } from './budget';
import { FREE_STOPS_PER_DAY, RESERVE_MICRO_USD, STALE_AFTER_MS } from './config';
import { isOpenStatus, lockRun, OPEN, writeRun, type RunRef } from './ownership';

const COPILOT = ['QUICK_ANSWER', 'DEEP_MEMO', 'DEEP_PLAN'] as const;

export interface RunView { id: string; status: AiRun['status']; conversationId: string | null; createdAt: string; finishedAt: string | null; message: MessageContent | null; thesisDraft: ThesisInput | null }

const savedOutput = (r: Pick<AiRun, 'output'>) => (r.output ?? {}) as { message?: unknown; thesisDraft?: ThesisInput | null };
export function toRunView(r: AiRun): RunView {
  const saved = savedOutput(r);
  const message = messageContentSchema.safeParse(saved.message);
  return { id: r.id, status: r.status, conversationId: r.conversationId, createdAt: r.createdAt.toISOString(), finishedAt: r.finishedAt?.toISOString() ?? null, message: message.success ? message.data : null, thesisDraft: saved.thesisDraft ?? null };
}

export const STOPPED: MessageContent = { type: 'error', message: 'This answer was stopped. It did not use your allowance.', charged: false };
const STOPPED_CHARGED: MessageContent = { type: 'error', message: 'This answer was stopped. You have stopped several answers today, so this one used your allowance.', charged: true };
export const INTERRUPTED: MessageContent = { type: 'error', message: 'This answer was interrupted on our side. It did not use your allowance. Please ask again.', charged: false };

const KEPT = ' The changes already made to the board were kept. You can undo them.';
/** What was put on the board stays there when the words are stopped or fail, and the person is told. Safe to apply twice. */
export const withBoardNote = <M extends MessageContent>(message: M, kept: boolean): M => (kept && message.type === 'error' && !message.message.endsWith(KEPT) ? { ...message, message: message.message + KEPT } : message);

/** Only one caller can close a run: the update applies only while it is still open. */
export async function closeRun(ref: RunRef, status: 'FAILED' | 'CANCELLED', error: string, plain: MessageContent): Promise<boolean> {
  const closed = await db.$transaction(async (tx) => {
    // The run row first: once it is closed no more changes to the board are saved.
    if (!(await writeRun(ref, { status, error, finishedAt: new Date(), output: { message: plain } }, { onlyOpen: true, tx }))) return false;
    const message = withBoardNote(plain, await runChangedBoard(ref.id, tx));
    if (message !== plain) await writeRun(ref, { output: { message } }, { tx });
    // A run whose server died never reported its cost. Counting the expected cost keeps the budget honest.
    if (error === 'stale') await tx.$executeRaw`UPDATE ai_runs SET cost_micro_usd = GREATEST(cost_micro_usd, CASE kind WHEN 'DEEP_MEMO' THEN ${RESERVE_MICRO_USD.deep}::int WHEN 'QUICK_ANSWER' THEN ${RESERVE_MICRO_USD.quick}::int ELSE ${RESERVE_MICRO_USD.task}::int END) WHERE id = ${ref.id}`;
    // The conversation may have been deleted while the run was going.
    await tx.$executeRaw`
      INSERT INTO messages (id, conversation_id, role, run_id, content)
      SELECT gen_random_uuid()::text, c.id, 'assistant', r.id, ${JSON.stringify(message)}::jsonb FROM ai_runs r JOIN conversations c ON c.id = r.conversation_id WHERE r.id = ${ref.id}`;
    return true;
  });
  if (closed && status === 'CANCELLED') await settleStopped(ref);
  else if (closed) await refund(ref.id, error);
  return closed;
}

const CHARGED_STOP = 'cancelled_charged';
/**
 * Decides once whether a stopped run is refunded. The model has usually been paid by then, so only the
 * first few stops of a day are free; without that, stopping late would be an unlimited free ride.
 */
export async function settleStopped(ref: RunRef): Promise<MessageContent> {
  const [debited, kept] = await Promise.all([db.usageEntry.count({ where: { runId: ref.id, kind: 'DEBIT' } }), runChangedBoard(ref.id)]);
  const [free, paid] = [withBoardNote(STOPPED, kept), withBoardNote(STOPPED_CHARGED, kept)];
  // Nothing was taken, so there is nothing to give back. If the charge comes after this, the run settles itself when it notices the stop.
  if (!debited) return free;
  const charged = await db.$transaction(async (tx) => {
    // Serialises one person's stops, so several at once cannot all count as the third.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-stop:${ref.userId}`}, 0))`;
    if (!(await lockRun(tx, ref))) return false;
    const run = await tx.aiRun.findUniqueOrThrow({ where: { id: ref.id }, select: { error: true } });
    if (run.error === CHARGED_STOP) return true;
    if (!(await tx.usageEntry.count({ where: { runId: ref.id, kind: 'DEBIT' } })) || await tx.usageEntry.count({ where: { runId: ref.id, kind: 'REFUND' } })) return false;
    const earlier = await tx.usageEntry.findMany({ where: { userId: ref.userId!, kind: 'REFUND', reason: 'stopped', createdAt: { gte: startOfDay() } }, distinct: ['runId'], select: { runId: true } });
    if (earlier.length < FREE_STOPS_PER_DAY) return false;
    await writeRun(ref, { error: CHARGED_STOP, output: { message: paid } }, { tx });
    await tx.message.updateMany({ where: { runId: ref.id, role: 'assistant' }, data: { content: paid } });
    return true;
  });
  if (!charged) {
    await refund(ref.id, 'stopped');
    await db.$transaction(async (tx) => { if (await lockRun(tx, ref)) await tx.message.updateMany({ where: { runId: ref.id, role: 'assistant' }, data: { content: free } }); });
  }
  return charged ? paid : free;
}

/** A failed refund must be seen: the run is already closed, so nothing else would notice. */
export async function refund(runId: string, reason: string): Promise<void> {
  try { await billingService.refundRun(runId, reason); } catch (e) { log.error('ai.refund_failed', { runId, reason, error: e instanceof Error ? e.name : 'unknown' }); }
}

export async function getOwnRun(userId: string, runId: string): Promise<RunView> {
  const find = () => db.aiRun.findFirst({ where: { id: runId, userId, kind: { in: [...COPILOT] } } });
  let run = await find();
  if (run && isOpenStatus(run.status) && Date.now() - run.createdAt.getTime() > STALE_AFTER_MS && await closeRun(run, 'FAILED', 'stale', INTERRUPTED)) run = await find();
  if (!run) throw new AppError('NOT_FOUND', 'We could not find that answer.');
  return toRunView(run);
}

export async function cancelOwnRun(userId: string, runId: string): Promise<RunView> {
  const run = await getOwnRun(userId, runId);
  if (isOpenStatus(run.status)) await closeRun({ id: runId, userId }, 'CANCELLED', 'cancelled', STOPPED);
  return getOwnRun(userId, runId);
}

/** For a scheduled job: fails and refunds runs whose server died, and retries refunds that did not go through. */
export async function reapStaleRuns(): Promise<{ closed: number; refunded: number }> {
  const stale = await db.aiRun.findMany({ where: { status: { in: [...OPEN] }, createdAt: { lt: new Date(Date.now() - STALE_AFTER_MS) } }, select: { id: true, userId: true }, take: 200 });
  let closed = 0;
  for (const r of stale) if (await closeRun(r, 'FAILED', 'stale', INTERRUPTED)) closed += 1;
  const failed = await db.aiRun.findMany({ where: { status: { in: ['FAILED', 'CANCELLED'] }, kind: { in: [...COPILOT] }, OR: [{ error: null }, { error: { not: CHARGED_STOP } }], createdAt: { gt: new Date(Date.now() - 2 * 86_400_000) } }, select: { id: true }, take: 500 });
  // refundRun ignores runs that were never charged or were already refunded.
  for (const r of failed) await refund(r.id, 'reaper');
  return { closed, refunded: failed.length };
}
