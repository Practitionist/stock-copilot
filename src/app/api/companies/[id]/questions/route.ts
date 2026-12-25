import { suggestQuestions } from '@/features/copilot/suggestions';
import { route } from '@/server/lib/route';
import { companyOf } from '../company';

/** Questions the figures of one company raise. */
export const GET = route<never, 'session', { id: string }>({ access: 'session', limit: { max: 60, windowSec: 60 } }, async ({ params }) => ({ questions: suggestQuestions(await companyOf(params.id)) }));
