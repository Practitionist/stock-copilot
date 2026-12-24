import { z } from 'zod';

/** Unknown fields are refused, so role, plan and completion flags cannot be slipped in. */
export const preferencesSchema = z.strictObject({
  market: z.enum(['IN', 'US']).optional(), explainLevel: z.enum(['PLAIN', 'DETAILED']).optional(), baseCurrency: z.enum(['INR', 'USD']).optional(),
  digest: z.boolean().optional(), theme: z.enum(['system', 'light', 'dark']).optional(),
}).refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type PreferencesInput = z.infer<typeof preferencesSchema>;

export const onboardingSchema = z.strictObject({
  market: z.enum(['IN', 'US']), explainLevel: z.enum(['PLAIN', 'DETAILED']),
  acceptTerms: z.literal(true), aiProcessing: z.boolean(), emailUpdates: z.boolean(),
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;
