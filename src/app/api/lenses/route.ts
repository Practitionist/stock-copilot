import { AppError } from '@/server/lib/errors';
import { route } from '@/server/lib/route';
import { createLens, createLensSchema, listActiveLenses, listLensesForAdmin } from '@/server/lenses';

const ADMIN = ['business_admin'] as const;
/** Everyone sees the live lenses. `?scope=admin` lists all of them with their release state. */
export const GET = route({ access: 'session' }, async ({ user, req }) => {
  if (new URL(req.url).searchParams.get('scope') !== 'admin') return { lenses: await listActiveLenses() };
  if (user.role !== 'business_admin') throw new AppError('FORBIDDEN', 'You do not have access to this.');
  return { lenses: await listLensesForAdmin() };
});
export const POST = route({ access: ADMIN, body: createLensSchema }, async ({ user, body }) => Response.json(await createLens(user.id, body), { status: 201 }));
