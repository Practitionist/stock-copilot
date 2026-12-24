import { filingService } from '@/server/filings';
import { route } from '@/server/lib/route';

export const DELETE = route<never, 'session', { id: string }>({ access: 'session' }, async ({ user, params }) => {
  await filingService.deleteUpload(user.id, params.id);
  return { deleted: true };
});
