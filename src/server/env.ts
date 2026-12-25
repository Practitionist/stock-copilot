import { z } from 'zod';
import { appDatabaseUrl } from '@/lib/database-url';
import { siteUrl } from '@/lib/site-url';

/** Every environment read goes through here. A blank variable counts as unset. No secret has a fallback. */
const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optional = z.preprocess(blank, z.string().trim().optional());
const flag = z.preprocess(blank, z.enum(['true', 'false']).default('false')).transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Or one of the names Vercel's Supabase integration sets. See src/lib/database-url.ts. */
  DATABASE_URL: z.preprocess(blank, z.string().min(1)),
  BETTER_AUTH_SECRET: z.preprocess(blank, z.string().min(32)),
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
  /** Uploaded files. Both, or they are kept on this machine (never in production). The secret key opens everything: server only. */
  SUPABASE_URL: z.preprocess(blank, z.url().optional()), SUPABASE_SECRET_KEY: optional,
  CRON_SECRET: optional,
  LANGFUSE_PUBLIC_KEY: optional, LANGFUSE_SECRET_KEY: optional, LANGFUSE_BASE_URL: optional, SENTRY_DSN: optional,
  INDIA_VENDOR_BASE_URL: optional, INDIA_VENDOR_API_KEY: optional, INDIA_VENDOR_LICENCE_REF: optional,
  /** SEBI Research Analyst registration. Unset = research-tool mode. See src/server/policy.ts. */
  SEBI_RA_REGISTRATION: optional,
  /** A private company list: a file path or an https address. See src/server/market/company-list.ts. */
  INSTRUMENT_LIST_SOURCE: optional, SEC_USER_AGENT: z.preprocess(blank, z.string().default('equity-research-client/1.0')),
});
export type Env = z.infer<typeof schema>;
let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse({ ...process.env, DATABASE_URL: appDatabaseUrl(process.env), NEXT_PUBLIC_APP_URL: siteUrl() });
  if (!parsed.success) throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => `${i.path.join('.')} (${i.message})`).join(', ')}`);
  return (cached = parsed.data);
}
/** Tests only. */
export const resetEnvForTests = () => { cached = undefined; };
