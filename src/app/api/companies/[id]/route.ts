import { AppError } from '@/server/lib/errors';
import { route } from '@/server/lib/route';
import { marketService } from '@/server/market';

/** GET /api/companies/NSE:TCS. Contains shared data only, never the viewer's own documents. */
export const GET = route<never, 'public', { id: string }>({ access: 'public', limit: { max: 120, windowSec: 60 } }, async ({ params }) => {
  let id = params.id;
  try { id = decodeURIComponent(id); } catch { /* already decoded */ }
  const company = await marketService.getCompany(id);
  if (!company) throw new AppError('NOT_FOUND', 'We could not find that company.');
  return company;
});
