import { createBoardSchema } from '@/contracts';
import { createBoard, getBoardOfConversation, listBoards } from '@/server/boards';
import { route } from '@/server/lib/route';

/** All boards as summaries. With ?conversation=<id>, that conversation's board in full, or null. */
export const GET = route({ access: 'session' }, async ({ user, req }) => {
  const conversation = new URL(req.url).searchParams.get('conversation');
  return conversation ? { board: await getBoardOfConversation(user.id, conversation) } : { boards: await listBoards(user.id) };
});
export const POST = route({ access: 'session', body: createBoardSchema, limit: { max: 30, windowSec: 3600 } }, async ({ user, body }) => Response.json(await createBoard(user.id, body), { status: 201, headers: { 'cache-control': 'private, no-store' } }));
