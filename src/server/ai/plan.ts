import 'server-only';
import { z } from 'zod';
import { PLAN_LIMITS, planIsOpen, planMessageSchema, type AskRequest, type PlanApproval, type PlanMessage, type ResearchPlan } from '@/contracts';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { evaluateGate } from './policy/gate';
import { findAdvisoryLanguage } from './validation/grounding';

/**
 * A plan is the answer of a small run of its own (DEEP_PLAN). It lives in the conversation as a message, so a refresh
 * shows it. Approving it starts the report as a second run whose key is made from the plan, so there can be only one.
 */
export const planRunKey = (userId: string, planId: string) => `plan:${userId}:${planId}`;
export const newPlanMessage = (planId: string, plan: ResearchPlan): PlanMessage => ({ type: 'plan', planId, plan, status: 'WAITING', expiresAt: new Date(Date.now() + PLAN_LIMITS.hours * 3_600_000).toISOString() });

const askedSchema = z.object({ question: z.string(), instrumentIds: z.array(z.string()), includePortfolio: z.boolean(), lens: z.string().nullable() });
const missing = () => new AppError('NOT_FOUND', 'We could not find that plan. Ask the question again to get a new one.');

async function loadPlan(userId: string, planId: string) {
  const run = await db.aiRun.findFirst({ where: { id: planId, userId, kind: 'DEEP_PLAN' }, select: { conversationId: true, input: true, output: true } });
  const message = planMessageSchema.safeParse((run?.output as { message?: unknown } | null)?.message);
  const asked = askedSchema.safeParse(run?.input);
  if (!run?.conversationId || !message.success || !asked.success) throw missing();
  return { conversationId: run.conversationId, message: message.data, asked: asked.data };
}

export interface ApprovedPlan extends ResearchPlan { id: string; /** Steps the person wrote or reworded. */ own: string[]; /** The question the plan was made for. Nothing in the approval can change it. */ request: AskRequest }
export async function openPlan(userId: string, approval: PlanApproval, idempotencyKey: string): Promise<ApprovedPlan> {
  const { conversationId, message, asked } = await loadPlan(userId, approval.id);
  if (!planIsOpen(message)) throw new AppError('CONFLICT', message.status === 'WAITING' ? 'This plan has expired. Ask the question again to get a new one.' : 'This plan is no longer waiting. Ask the question again to get a new one.');
  const steps = [...new Set(approval.steps)], own = steps.filter((s) => !message.plan.steps.includes(s));
  for (const step of own) {
    // What the person writes is read by the researchers, so it passes the same gate as a question.
    const gate = evaluateGate(step);
    if (gate.action === 'DECLINE') throw new AppError('INVALID_INPUT', `This step cannot be used: "${step}". ${gate.headline}`);
    if (gate.action === 'REFRAME' || findAdvisoryLanguage(step).length || /\bshould\s+(?:buy|sell|hold|invest|exit)\b/i.test(step)) throw new AppError('INVALID_INPUT', `This step asks for advice, which we do not give: "${step}". Ask for evidence instead.`);
  }
  const companies = message.plan.companies.map((c) => c.id);
  return {
    ...message.plan, id: approval.id, steps, own,
    request: { question: asked.question, depth: 'deep', conversationId, instrumentIds: companies.length ? companies : asked.instrumentIds, includePortfolio: asked.includePortfolio, ...(asked.lens ? { lensSlug: asked.lens.split('@')[0] } : {}), idempotencyKey },
  };
}

/** Changes the plan where it is kept: in the conversation and on its run. False when either is gone. */
async function setPlan(userId: string, planId: string, change: Partial<Pick<PlanMessage, 'status' | 'plan'>>, onlyWaiting: boolean): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const [run] = await tx.$queryRaw<{ output: unknown }[]>`SELECT output FROM ai_runs WHERE id = ${planId} AND user_id = ${userId} AND kind = 'DEEP_PLAN' FOR UPDATE`;
    const old = planMessageSchema.safeParse((run?.output as { message?: unknown } | null)?.message);
    if (!old.success || (onlyWaiting && old.data.status !== 'WAITING')) return false;
    const message = { ...old.data, ...change };
    await tx.aiRun.update({ where: { id: planId }, data: { output: { message } } });
    return (await tx.message.updateMany({ where: { runId: planId, role: 'assistant' }, data: { content: message } })).count > 0;
  });
}
/** Shown with the steps that were really used. */
export const markApproved = (userId: string, plan: ApprovedPlan): Promise<boolean> => setPlan(userId, plan.id, { status: 'APPROVED', plan: { steps: plan.steps, sections: plan.sections, companies: plan.companies } }, false);
export async function dismissPlan(userId: string, planId: string): Promise<{ dismissed: boolean }> {
  await loadPlan(userId, planId);
  return { dismissed: await setPlan(userId, planId, { status: 'DISMISSED' }, true) };
}
