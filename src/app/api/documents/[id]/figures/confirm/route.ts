import { confirmReportSchema } from '@/contracts';
import { route } from '@/server/lib/route';
import { confirmReport } from '@/server/reports';

export const POST = route<typeof confirmReportSchema, 'session', { id: string }>({ access: 'session', body: confirmReportSchema, limit: { max: 60, windowSec: 3600 } }, async ({ user, params, body }) => confirmReport(user.id, params.id, body));
