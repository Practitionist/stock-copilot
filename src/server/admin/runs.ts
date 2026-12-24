import 'server-only';
import { RunKind, RunStatus } from '@/generated/prisma/enums';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';

const safe = { id: true, kind: true, status: true, instrumentId: true, modelId: true, promptRefs: true, inputTokens: true, outputTokens: true, costMicroUsd: true, latencyMs: true, requestId: true, createdAt: true, finishedAt: true } as const;
const pick = <T extends string>(values: Record<string, T>, v: string | null): T | undefined => Object.values(values).find((x) => x === v);

/** What people asked and what they were told is never selected here. */
export async function listRuns(params: URLSearchParams, page: number, take = 50) {
  const where = { kind: pick(RunKind, params.get('kind')), status: pick(RunStatus, params.get('status')) };
  const [runs, total] = await Promise.all([db.aiRun.findMany({ where, select: safe, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * take, take }), db.aiRun.count({ where })]);
  return { runs, total, page };
}

/** Validation reports can quote the answer, so only their shape is shown: numbers, flags and list lengths. */
export function summarise(value: unknown): Record<string, number | boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).flatMap(([k, v]): [string, number | boolean][] => (typeof v === 'number' || typeof v === 'boolean' ? [[k, v]] : Array.isArray(v) ? [[`${k}Count`, v.length]] : [])));
}

export async function getRun(id: string) {
  const run = await db.aiRun.findUnique({ where: { id }, select: { ...safe, error: true, validation: true, evidence: true, steps: { orderBy: { ordinal: 'asc' }, select: { id: true, ordinal: true, type: true, name: true, durationMs: true, inputTokens: true, outputTokens: true, error: true, createdAt: true } } } });
  if (!run) throw new AppError('NOT_FOUND', 'No run with that id.');
  const { validation, evidence, error, steps, ...rest } = run;
  // Error text can carry a fragment of the prompt, so staff get the fact of it and use the request id to find the log.
  return { run: { ...rest, failed: error !== null, validation: summarise(validation), evidence: summarise(evidence), steps: steps.map(({ error: e, ...s }) => ({ ...s, failed: e !== null })) }, contentHidden: true };
}
