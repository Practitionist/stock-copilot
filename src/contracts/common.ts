import { z } from 'zod';

/** Provenance shown next to every number. */
export const provenanceSchema = z.object({
  source: z.string(),
  sourceUrl: z.string().nullable(),
  asOf: z.string(), // ISO date
  licence: z.enum(['PUBLIC', 'COMMERCIAL', 'UNLICENSED', 'USER', 'TEST']),
});
export type Provenance = z.infer<typeof provenanceSchema>;

/** One stored figure and what it was when it was cited. */
export const figureRefSchema = z.object({ instrumentId: z.string(), metricKey: z.string(), periodType: z.enum(['ANNUAL', 'QUARTER']), periodEnd: z.string(), value: z.number() });
export type FigureRef = z.infer<typeof figureRefSchema>;

/** A document passage or a computed fact. `id` is what the model cites: "f12" or "p3". */
export const citationSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('fact'),
    id: z.string(),
    label: z.string(),
    display: z.string(),
    formulaVersion: z.string().nullable(),
    provenance: provenanceSchema,
    /** The stored figures it rests on, so that a later change can be noticed. Left out when it cannot be looked up again. */
    basis: z.array(figureRefSchema).optional(),
  }),
  z.object({
    type: z.literal('passage'),
    id: z.string(),
    filingId: z.string(),
    filingTitle: z.string(),
    page: z.number().nullable(),
    section: z.string().nullable(),
    /** The exact words the answer shows or relies on. */
    quote: z.string(),
    /** `quote` with a little of the document around it. Older answers do not have it. */
    context: z.string().optional(),
    /** Set when one passage carries several statements: every part to highlight, `quote` first. */
    marks: z.array(z.string()).optional(),
    provenance: provenanceSchema,
  }),
]);
export type Citation = z.infer<typeof citationSchema>;

export const errorCodes = [
  'UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'INVALID_INPUT', 'RATE_LIMITED', 'ALLOWANCE_EXHAUSTED',
  'PLAN_LIMIT', 'CONFLICT', 'NOT_CONFIGURED', 'REGULATORY_GATE', 'UNAVAILABLE', 'INTERNAL',
] as const;
export type ErrorCode = (typeof errorCodes)[number];
export const apiErrorSchema = z.object({
  error: z.object({ code: z.enum(errorCodes), message: z.string(), requestId: z.string().optional(), details: z.unknown().optional() }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

export const roles = ['investor', 'business_admin', 'staff_engineer'] as const;
export type Role = (typeof roles)[number];
export interface SessionUser { id: string; name: string; email: string; role: Role; onboardingCompleted: boolean; twoFactorEnabled: boolean }
