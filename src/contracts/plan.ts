import { z } from 'zod';

/**
 * A full report starts with a plan. The person can take steps out, reword them or add one. Only an approved plan starts
 * the work and uses the allowance.
 */
export const PLAN_LIMITS = { minSteps: 3, maxSteps: 6, stepChars: 240, hours: 24 } as const;
/** Parts of a board a report may fill, in the order they are offered. */
export const PLAN_SECTIONS = {
  tiles: 'Headline figures', chart: 'Charts over time', compare: 'A side-by-side table', statements: 'Statement tables', moneyFlow: 'Where the money went', redFlags: 'Accounting checks', quotes: 'Quotes from the filings', note: 'A short note on what stands out',
} as const;
export type PlanSection = keyof typeof PLAN_SECTIONS;
export const planSectionSchema = z.enum(Object.keys(PLAN_SECTIONS) as [PlanSection, ...PlanSection[]]);
export const planStepSchema = z.string().trim().min(5).max(PLAN_LIMITS.stepChars);

export const researchPlanSchema = z.object({ steps: z.array(z.string()).min(1).max(PLAN_LIMITS.maxSteps), companies: z.array(z.object({ id: z.string(), name: z.string() })), sections: z.array(planSectionSchema) });
export type ResearchPlan = z.infer<typeof researchPlanSchema>;

/** Kept in the conversation, so a refresh shows it again. After `expiresAt` it can no longer be started. */
export const planMessageSchema = z.object({ type: z.literal('plan'), planId: z.string(), plan: researchPlanSchema, status: z.enum(['WAITING', 'APPROVED', 'DISMISSED']), expiresAt: z.string() });
export type PlanMessage = z.infer<typeof planMessageSchema>;
export const planIsOpen = (m: Pick<PlanMessage, 'status' | 'expiresAt'>, now = Date.now()): boolean => m.status === 'WAITING' && Date.parse(m.expiresAt) > now;

/** Sent with a question to start the work. The question, companies and settings are the ones the plan was made for. */
export const planApprovalSchema = z.object({ id: z.string().min(1).max(64), steps: z.array(planStepSchema).min(1).max(PLAN_LIMITS.maxSteps) });
export type PlanApproval = z.infer<typeof planApprovalSchema>;
