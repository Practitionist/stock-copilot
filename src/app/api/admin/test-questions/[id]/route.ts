import { route } from '@/server/lib/route';
import { deleteTestQuestion, judgeTestQuestion } from '@/server/test-questions';
import { judgeSchema } from '@/server/test-questions/schemas';

export const PATCH = route<typeof judgeSchema, readonly ['business_admin'], { id: string }>({ access: ['business_admin'], body: judgeSchema }, ({ user, params, body }) => judgeTestQuestion(user.id, params.id, body));
export const DELETE = route<never, readonly ['business_admin'], { id: string }>({ access: ['business_admin'] }, ({ user, params }) => deleteTestQuestion(user.id, params.id));
