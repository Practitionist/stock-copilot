import { listConversations } from '@/server/ai';
import { route } from '@/server/lib/route';
export const GET = route({ access: 'session' }, async ({ user }) => ({ conversations: await listConversations(user.id) }));
