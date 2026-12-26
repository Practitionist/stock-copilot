import { documentChangeSchema } from '@/contracts';
import { changeDocument, filingService, getDocument } from '@/server/filings';
import { route } from '@/server/lib/route';

export const GET = route<never, 'session', { id: string }>({ access: 'session' }, async ({ user, params }) => ({ document: await getDocument(user.id, params.id) }));

/** Corrects what we worked out about it. */
export const PATCH = route<typeof documentChangeSchema, 'session', { id: string }>({ access: 'session', body: documentChangeSchema }, async ({ user, params, body }) => ({ document: await changeDocument(user.id, params.id, body) }));

export const DELETE = route<never, 'session', { id: string }>({ access: 'session' }, async ({ user, params }) => {
  await filingService.deleteUpload(user.id, params.id);
  return { deleted: true };
});
