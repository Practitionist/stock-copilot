import { route } from '@/server/lib/route';
import { createTestQuestion } from '@/server/test-questions';
import { testQuestionSchema } from '@/server/test-questions/schemas';

export const POST = route({ access: ['business_admin'], body: testQuestionSchema }, async ({ user, body }) => Response.json(await createTestQuestion(user.id, body), { status: 201 }));
