import { saveEditsSchema, startReportSchema } from '@/contracts';
import { route } from '@/server/lib/route';
import { getReportFigures, saveReportEdits, startReading, stopUsingReport } from '@/server/reports';

/** Reading usually takes a few seconds. A second request while one runs changes nothing, so a lost reply is no problem. */
export const maxDuration = 120;
type Id = { id: string };
export const GET = route<never, 'session', Id>({ access: 'session' }, async ({ user, params }) => getReportFigures(user.id, params.id));
export const POST = route<typeof startReportSchema, 'session', Id>({ access: 'session', body: startReportSchema, limit: { max: 20, windowSec: 3600 } }, async ({ user, params, body }) => {
  await startReading(user.id, params.id, body.instrumentId);
  return getReportFigures(user.id, params.id);
});
export const PUT = route<typeof saveEditsSchema, 'session', Id>({ access: 'session', body: saveEditsSchema, limit: { max: 600, windowSec: 3600 } }, async ({ user, params, body }) => saveReportEdits(user.id, params.id, body.revision, body.edits));
/** Stops using the figures. The document stays. */
export const DELETE = route<never, 'session', Id>({ access: 'session' }, async ({ user, params }) => stopUsingReport(user.id, params.id));
