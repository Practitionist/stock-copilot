'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { attempt } from '@/features/settings/action-result';
import { requireUser } from '@/server/auth/session';
import { AppError } from '@/server/lib/errors';
import { addToWatchlist, createWatchlist, deleteWatchlist, followCompany, removeFromWatchlist, renameWatchlist } from '@/server/portfolio/watchlists';

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(60);

function check<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError('INVALID_INPUT', 'Use a name of 1 to 60 characters.');
  return parsed.data;
}
/** Signed-in user first, then the change. The services scope everything by that user. */
const mine = <T>(work: (userId: string) => Promise<T>) => attempt(async () => {
  const user = await requireUser();
  const done = await work(user.id);
  revalidatePath('/watchlists');
  return done;
});

export async function createListAction(listName: string) { return mine(async (u) => ({ id: (await createWatchlist(u, check(name, listName))).id })); }
export async function renameListAction(listId: string, listName: string) { return mine((u) => renameWatchlist(u, check(id, listId), check(name, listName))); }
export async function deleteListAction(listId: string) { return mine((u) => deleteWatchlist(u, check(id, listId))); }
export async function addCompanyAction(listId: string, instrumentId: string) { return mine((u) => addToWatchlist(u, check(id, listId), check(id, instrumentId))); }
export async function removeCompanyAction(listId: string, instrumentId: string) { return mine((u) => removeFromWatchlist(u, check(id, listId), check(id, instrumentId))); }
/**
 * Used from other screens, so it does not refresh the one it is called from. During onboarding that refresh swapped
 * the page frame and threw away what had just been picked. The watchlists page reads its data afresh when opened.
 */
export async function followCompanyAction(instrumentId: string) {
  return attempt(async () => followCompany((await requireUser()).id, check(id, instrumentId)));
}
