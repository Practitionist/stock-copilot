import 'server-only';
import type { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import type { RunKind } from '@/generated/prisma/enums';
import { db, type Tx } from '@/server/db';
import { log, requestContext } from '@/server/lib/log';
import { goneOf } from '@/server/privacy/deleted-source';
import { LIMITS, RESERVE_MICRO_USD } from './config';
import { aiPermission } from './permission';
import { composeInstructions, refs, SYSTEM, type Prompt } from './prompts';
import type { AgentRuntime } from './runtime/port';
import { watchRun, writeRun } from './ownership';
import { StepRecorder } from './steps';

const BUDGET_TEXT = 'Today’s limit for AI work has been reached.';
export type TaskResult<T> = { ok: true; output: T; runId: string } | { ok: false; reason: 'not_configured' | 'no_consent' | 'budget' | 'failed'; text: string };
export interface TaskInput<T> {
  kind: RunKind; purpose: string; prompt: Prompt; message: string; output: z.ZodType<T>; runtime: AgentRuntime;
  /** Who it is for. Null for work on shared filings. */
  userId: string | null;
  instrumentId?: string | null; signal?: AbortSignal;
  /** Stored for audit. Ids and short labels only. */
  auditInput: Prisma.InputJsonObject;
  /** The person's own documents it was given. When one is deleted meanwhile, nothing it wrote is kept. */
  reads?: readonly string[];
  /** Tests inject a runtime and skip the key check. */
  configured?: boolean;
}

/** One small model call with the same budget, limits and audit record as the copilot. Never debits an allowance. */
export async function runTask<T>(input: TaskInput<T>): Promise<TaskResult<T>> {
  const ask = (runId?: string) => aiPermission({ userId: input.userId, runId, reserveMicroUsd: RESERVE_MICRO_USD.task, configured: input.configured });
  const permission = await ask();
  if (!permission.ok) return { ok: false, reason: permission.reason, text: permission.reason === 'budget' ? BUDGET_TEXT : permission.text };
  const prompts = [SYSTEM, input.prompt];
  const run = await db.aiRun.create({ data: { userId: input.userId, kind: input.kind, status: 'RUNNING', instrumentId: input.instrumentId ?? null, input: input.auditInput, promptRefs: refs(prompts), requestId: requestContext.getStore()?.requestId } });
  const started = Date.now();
  const ref = { id: run.id, userId: input.userId };
  const close = (data: Prisma.AiRunUpdateManyMutationInput, tx?: Tx) => writeRun(ref, { ...data, latencyMs: Date.now() - started, finishedAt: new Date() }, { onlyOpen: true, tx });
  // Asked again now that the row exists, so tasks started together see each other.
  const still = await ask(run.id);
  if (!still.ok) { await close({ status: 'CANCELLED', error: still.code }); return { ok: false, reason: still.reason, text: still.reason === 'budget' ? BUDGET_TEXT : still.text }; }

  const steps = new StepRecorder(ref);
  const controller = new AbortController();
  const stopWatching = watchRun(ref, controller);
  const result = await input.runtime.run({
    purpose: input.purpose, model: 'quick', instructions: composeInstructions(prompts), messages: [{ role: 'user', content: input.message }], output: input.output,
    limits: LIMITS.task, signal: input.signal ? AbortSignal.any([input.signal, controller.signal]) : controller.signal, trace: { runId: run.id, prompts: refs(prompts) }, onStep: steps.add,
  }).finally(stopWatching);
  await steps.flush();
  // Whatever happened to the run, the money is spent.
  await writeRun(ref, { costMicroUsd: result.costMicroUsd, inputTokens: result.inputTokens, outputTokens: result.outputTokens });
  const usage = { modelId: result.modelId, inputTokens: result.inputTokens, outputTokens: result.outputTokens, costMicroUsd: result.costMicroUsd };
  if (result.output === null) {
    await close({ ...usage, status: result.stop === 'cancelled' ? 'CANCELLED' : 'FAILED', error: result.error ?? result.stop });
    log.warn('ai.task_failed', { runId: run.id, purpose: input.purpose, stop: result.stop });
    return { ok: false, reason: 'failed', text: 'The AI could not finish this. Please try again.' };
  }
  // The account may have been erased, or a document deleted, while the model was writing. Then the text is dropped, not returned.
  const kept = await db.$transaction(async (tx) => {
    const gone = (await goneOf(tx, input.reads ?? [])).length > 0;
    return await close({ ...usage, ...(gone ? { status: 'CANCELLED', error: 'source_deleted' } : { status: 'SUCCEEDED', output: result.output as Prisma.InputJsonValue }) }, tx) && !gone;
  });
  if (!kept) return { ok: false, reason: 'failed', text: 'This was stopped.' };
  return { ok: true, output: result.output, runId: run.id };
}
