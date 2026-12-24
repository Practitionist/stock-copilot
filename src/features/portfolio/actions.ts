'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { csvImportSchema, holdingInputSchema } from '@/contracts';
import { attempt } from '@/features/settings/action-result';
import { requireUser } from '@/server/auth/session';
import { AppError } from '@/server/lib/errors';
import { rateLimit } from '@/server/lib/rate-limit';
import { confirmImport, createPortfolio, deletePortfolio, previewImport, removeHolding, renamePortfolio, setHolding, type ImportCheck } from '@/server/portfolio';
import type { Held, ImportMode, Lot, MergeMode } from '@/server/portfolio/merge';
import { chosenId } from './choices';

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(60);
const BAD_NAME = 'Use a name of 1 to 60 characters.';

function check<T>(schema: z.ZodType<T>, value: unknown, message = 'Some of the details are not valid.'): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError('INVALID_INPUT', message);
  return parsed.data;
}
const mine = <T>(work: (userId: string) => Promise<T>) => attempt(async () => {
  const user = await requireUser();
  const result = await work(user.id);
  revalidatePath('/portfolio');
  return result;
});

/** Sent by the browser: what the person was shown. It is only ever compared with what is stored. */
const lot = z.object({ quantity: z.number().nonnegative(), avgCost: z.number().nonnegative() });

export async function previewImportAction(portfolioName: string, csv: string) {
  return attempt<ImportCheck>(async () => {
    const user = await requireUser();
    await rateLimit(`import:${user.id}`, { max: 30, windowSec: 600 });
    return previewImport(check(csvImportSchema.shape.csv, csv, 'The file is empty or larger than 500 KB.'), { userId: user.id, name: check(name, portfolioName, BAD_NAME) });
  });
}

export async function confirmImportAction(portfolioName: string, csv: string, choices: Record<string, string>, merge: { mode: ImportMode; seen: Held }) {
  return mine(async (userId) => {
    const input = check(z.object({ portfolioName: name, csv: csvImportSchema.shape.csv, choices: z.record(z.string(), id), mode: z.enum(['add', 'replace', 'keep']), seen: z.record(z.string(), lot) }), { portfolioName, csv, choices, ...merge });
    await rateLimit(`import:${userId}`, { max: 30, windowSec: 600 });
    // Matched again on the server: the browser only says which candidate it picked.
    const { portfolioId, imported } = await confirmImport(userId, input.portfolioName, input.csv, { mode: input.mode, seen: input.seen, pick: (row) => chosenId(row, input.choices) });
    return { portfolioId, imported };
  });
}

export async function createPortfolioAction(portfolioName: string) { return mine((u) => createPortfolio(u, check(name, portfolioName, BAD_NAME))); }
export async function renamePortfolioAction(portfolioId: string, portfolioName: string) { return mine((u) => renamePortfolio(u, check(id, portfolioId), check(name, portfolioName, BAD_NAME))); }
export async function deletePortfolioAction(portfolioId: string) { return mine((u) => deletePortfolio(u, check(id, portfolioId))); }
export async function setHoldingAction(portfolioId: string, holding: { instrumentId: string; quantity: number; avgCost: number }, merge: { ifHeld: MergeMode | 'ask'; seen?: Lot }) {
  return mine((u) => setHolding(u, check(id, portfolioId), check(holdingInputSchema, holding, 'Enter a quantity above zero and an average price of zero or more.'),
    check(z.object({ ifHeld: z.enum(['ask', 'add', 'replace']), seen: lot.optional() }), merge)));
}
export async function removeHoldingAction(portfolioId: string, holdingId: string) { return mine((u) => removeHolding(u, check(id, portfolioId), check(id, holdingId))); }
