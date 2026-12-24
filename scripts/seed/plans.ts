import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { db } from '@/server/db';
import { env } from '@/server/env';

/**
 * Real prices are not kept in this repository. They come from a JSON file outside git, given by
 * `--catalogue <path>` or PLAN_CATALOGUE_PATH. `amountMinor` is in paise and includes GST.
 */
const interval = z.enum(['MONTH', 'YEAR']);
const catalogueSchema = z.object({
  plans: z.array(z.object({
    id: z.enum(['free', 'plus', 'pro']), name: z.string().trim().min(1).max(40), rank: z.number().int().min(0),
    quickPerMonth: z.number().int().min(0), deepPerMonth: z.number().int().min(0), thesisLimit: z.number().int().min(0), features: z.array(z.string().trim().min(1).max(120)).max(12),
    prices: z.array(z.object({ interval, currency: z.string().regex(/^[A-Z]{3}$/), amountMinor: z.number().int().positive() })),
  })).refine((plans) => new Set(plans.map((p) => p.id)).size === 3 && plans.length === 3, 'free, plus and pro must each appear once'),
  packs: z.array(z.object({ id: z.string().regex(/^[a-z0-9-]{1,40}$/), name: z.string().trim().min(1).max(60), unit: z.enum(['QUICK', 'DEEP']), quantity: z.number().int().positive(), currency: z.string().regex(/^[A-Z]{3}$/), amountMinor: z.number().int().positive(), validDays: z.number().int().min(1).max(365) })),
}).strict();
export type Catalogue = z.infer<typeof catalogueSchema>;

const inr = (rupees: number) => ({ currency: 'INR', amountMinor: rupees * 100 });
/** `features` says only what the limits do not: those are written out from the numbers (server/billing/plan-lines.ts). The limits are the planned ones; the prices are made up so nobody can mistake them for real ones. */
const TEST_CATALOGUE: Catalogue = {
  plans: [
    { id: 'free', name: 'Free', rank: 0, quickPerMonth: 15, deepPerMonth: 0, thesisLimit: 2, prices: [], features: ['Company pages and red flags'] },
    { id: 'plus', name: 'Plus', rank: 1, quickPerMonth: 200, deepPerMonth: 3, thesisLimit: 15, prices: [{ interval: 'MONTH', ...inr(111) }, { interval: 'YEAR', ...inr(1111) }], features: ['Checks on every new filing'] },
    { id: 'pro', name: 'Pro', rank: 2, quickPerMonth: 1000, deepPerMonth: 12, thesisLimit: 100, prices: [{ interval: 'MONTH', ...inr(222) }, { interval: 'YEAR', ...inr(2222) }], features: ['Checks on every new filing'] },
  ],
  packs: [
    { id: 'quick-100', name: '100 quick answers', unit: 'QUICK', quantity: 100, ...inr(33), validDays: 365 },
    { id: 'deep-5', name: '5 full reports', unit: 'DEEP', quantity: 5, ...inr(44), validDays: 365 },
  ],
};

/** Set only by scripts/preview-database.mjs. A preview sells nothing, so made-up prices are safe there. */
export const isPreviewSeed = () => process.env.PREVIEW_SEED === 'true' && process.env.VERCEL_ENV === 'preview';
export const isLocalDatabase = (url: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);

export async function loadCatalogue(path: string | undefined, databaseUrl: string): Promise<{ catalogue: Catalogue; test: boolean }> {
  if (path) return { catalogue: catalogueSchema.parse(JSON.parse(await readFile(path, 'utf8'))), test: false };
  if (!isLocalDatabase(databaseUrl) && !isPreviewSeed()) throw new Error('This is not a local database, so test prices are refused. Give the real catalogue with --catalogue <path> or PLAN_CATALOGUE_PATH.');
  return { catalogue: TEST_CATALOGUE, test: true };
}

/** Creates what is missing. Existing rows are left alone so an admin's price change is never undone by a deploy. */
export async function seedPlans(path: string | undefined): Promise<{ plans: number; prices: number; packs: number; testPrices: boolean }> {
  const { catalogue, test } = await loadCatalogue(path, env().DATABASE_URL);
  const plans = await db.plan.createMany({ data: catalogue.plans.map((p) => ({ id: p.id, name: p.name, rank: p.rank, quickPerMonth: p.quickPerMonth, deepPerMonth: p.deepPerMonth, thesisLimit: p.thesisLimit, features: p.features })), skipDuplicates: true });
  const prices = await db.planPrice.createMany({ data: catalogue.plans.flatMap((p) => p.prices.map((price) => ({ planId: p.id, ...price }))), skipDuplicates: true });
  const packs = await db.topupPack.createMany({ data: catalogue.packs, skipDuplicates: true });
  return { plans: plans.count, prices: prices.count, packs: packs.count, testPrices: test };
}
