import { z } from 'zod';
import { appDatabaseUrl, withoutDatabase } from '@/lib/database-url';
import { siteUrl } from '@/lib/site-url';
import { missingStorage, storageVars } from '@/lib/storage-settings';

/** Every environment read goes through here. A blank variable counts as unset. No secret has a fallback. */
const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optional = z.preprocess(blank, z.string().trim().optional());
const flag = z.preprocess(blank, z.enum(['true', 'false']).default('false')).transform((v) => v === 'true');

/** Required. Only a preview without a database may leave it out: nobody can sign in there and nothing is saved, so it is never used. */
const neededForData = (min: number) => z.preprocess((v) => blank(v) ?? (withoutDatabase() ? '' : undefined), z.string().refine((v) => v.length >= min || withoutDatabase(), `needs at least ${min} characters`));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Or one of the names Vercel's Neon or Supabase integration sets. See src/lib/database-url.ts. */
  DATABASE_URL: neededForData(1),
  BETTER_AUTH_SECRET: neededForData(32),
  NEXT_PUBLIC_APP_URL: z.preprocess(blank, z.url().default('http://localhost:3000')),
  GOOGLE_CLIENT_ID: optional, GOOGLE_CLIENT_SECRET: optional,
  AUTH_EMAIL_ENABLED: flag, RESEND_API_KEY: optional, RESEND_FROM_EMAIL: optional,
  AI_GATEWAY_API_KEY: optional, VERCEL_OIDC_TOKEN: optional,
  AI_MODEL_QUICK: z.preprocess(blank, z.string().default('anthropic/claude-haiku-5.5')),
  AI_MODEL_DEEP: z.preprocess(blank, z.string().default('anthropic/claude-sonnet-5.6')),
  AI_MODEL_FALLBACK: z.preprocess(blank, z.string().default('google/gemini-3.8-flash')),
  AI_MODEL_EMBEDDING: z.preprocess(blank, z.string().default('openai/text-embedding-3-small')),
  AI_ENABLED: z.preprocess(blank, z.enum(['true', 'false']).default('true')).transform((v) => v === 'true'),
  AI_DAILY_BUDGET_USD: z.preprocess(blank, z.coerce.number().positive().default(10)),
  AI_USER_DAILY_BUDGET_USD: z.preprocess(blank, z.coerce.number().positive().default(1)),
  RAZORPAY_KEY_ID: optional, RAZORPAY_SECRET: optional, RAZORPAY_WEBHOOK_SECRET: optional,
  /** Uploaded files, in any store that speaks S3. All five, or only the bucket with Vercel's Neon integration (src/lib/storage-settings.ts), or none: then they are kept on this machine (never in production). The secret key opens every file: server only. */
  STORAGE_ENDPOINT: z.preprocess(blank, z.url().refine((v) => /^https:|^http:\/\/(?:localhost|127\.0\.0\.1)[:/]/.test(v), 'must start with https://').optional()),
  STORAGE_REGION: optional, STORAGE_BUCKET: optional, STORAGE_ACCESS_KEY_ID: optional, STORAGE_SECRET_ACCESS_KEY: optional,
  CRON_SECRET: optional,
  LANGFUSE_PUBLIC_KEY: optional, LANGFUSE_SECRET_KEY: optional, LANGFUSE_BASE_URL: optional, SENTRY_DSN: optional,
  INDIA_VENDOR_BASE_URL: optional, INDIA_VENDOR_API_KEY: optional, INDIA_VENDOR_LICENCE_REF: optional,
  /** SEBI Research Analyst registration. Unset = research-tool mode. See src/server/policy.ts. */
  SEBI_RA_REGISTRATION: optional,
  /** Who to write to when something is wrong or a sign-in is lost. Shown on the grievance and forgot-password pages. */
  GRIEVANCE_OFFICER_NAME: optional, GRIEVANCE_CONTACT_EMAIL: z.preprocess(blank, z.email().optional()),
  /** A private company list: a file path or an https address. See src/server/market/company-list.ts. */
  INSTRUMENT_LIST_SOURCE: optional, SEC_USER_AGENT: z.preprocess(blank, z.string().default('equity-research-client/1.0')),
}).superRefine((vars, context) => {
  for (const name of missingStorage(vars)) context.addIssue({ code: 'custom', path: [name], message: 'missing: file storage needs all five STORAGE_ settings, or none' });
});
export type Env = z.infer<typeof schema>;
let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse({ ...process.env, ...storageVars(process.env), DATABASE_URL: appDatabaseUrl(process.env), NEXT_PUBLIC_APP_URL: siteUrl() });
  if (!parsed.success) throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => `${i.path.join('.')} (${i.message})`).join(', ')}`);
  return (cached = parsed.data);
}
/** Whether AI can be paid for: with a key, or on Vercel, which hands a short-lived one to each request instead of to the settings. */
export const hasAiAccess = (): boolean => { const e = env(); return Boolean(e.AI_GATEWAY_API_KEY || e.VERCEL_OIDC_TOKEN || process.env.VERCEL === '1'); };
/** Tests only. */
export const resetEnvForTests = () => { cached = undefined; };
