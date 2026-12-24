import { z } from 'zod';

const reason = z.string().trim().min(5).max(500);
const count = z.number().int().min(0).max(1_000_000);
const paise = z.number().int().min(100).max(100_000_000);

export const allowanceSchema = z.strictObject({ unit: z.enum(['QUICK', 'DEEP']), delta: z.number().int().min(-10_000).max(10_000).refine((n) => n !== 0, 'Enter a number other than zero'), reason, idempotencyKey: z.uuid() });
export const planSchema = z.strictObject({ name: z.string().trim().min(2).max(40).optional(), quickPerMonth: count.optional(), deepPerMonth: count.optional(), thesisLimit: count.optional(), features: z.array(z.string().trim().min(2).max(120)).max(12).optional(), active: z.boolean().optional(), reason });
export const priceSchema = z.strictObject({ amountMinor: paise.optional(), razorpayPlanId: z.string().regex(/^plan_[A-Za-z0-9]+$/).nullable().optional(), active: z.boolean().optional(), reason });
export const packSchema = z.strictObject({ name: z.string().trim().min(2).max(60), unit: z.enum(['QUICK', 'DEEP']), quantity: z.number().int().min(1).max(100_000), currency: z.enum(['INR', 'USD']), amountMinor: paise, validDays: z.number().int().min(1).max(365), active: z.boolean(), reason });
export const correctionSchema = z.strictObject({ title: z.string().trim().min(5).max(160), description: z.string().trim().min(10).max(5000), affected: z.string().trim().max(500).nullable(), occurredAt: z.iso.datetime(), fixedAt: z.iso.datetime().nullable(), published: z.boolean() });
export const correctionPatchSchema = correctionSchema.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export const privacyRequestUpdateSchema = z.strictObject({ status: z.enum(['IN_PROGRESS', 'COMPLETED', 'REJECTED']), note: z.string().trim().min(5).max(1000) });
export type AllowanceChange = z.infer<typeof allowanceSchema>;
export const reasonSchema = z.strictObject({ reason });
