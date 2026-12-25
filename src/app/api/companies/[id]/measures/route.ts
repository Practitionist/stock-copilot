import { toMeasures } from '@/features/thesis/measures';
import { route } from '@/server/lib/route';
import { companyOf } from '../company';

/** What a reason can be built on: each measure of one company with its recent readings. */
export const GET = route<never, 'session', { id: string }>({ access: 'session', limit: { max: 60, windowSec: 60 } }, async ({ params }) => ({ measures: toMeasures(await companyOf(params.id)) }));
