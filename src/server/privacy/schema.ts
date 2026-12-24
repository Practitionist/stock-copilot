import { z } from 'zod';
import { consentPurposes, eraseRequestSchema } from '../../contracts/privacy.ts';

const change = z.strictObject({ purpose: z.enum(consentPurposes), granted: z.boolean() });
/** One change, or several made together so a form with two boxes is one request. */
export const consentChangeSchema = z.union([change, z.strictObject({ changes: z.array(change).min(1).max(consentPurposes.length) })]);
/** `password` is needed when the account has one. */
export const eraseBodySchema = eraseRequestSchema.extend({ password: z.string().min(1).max(200).optional() });
