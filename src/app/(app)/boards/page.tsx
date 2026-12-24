import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { LinkButton } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import { BoardList } from '@/features/boards/board-list';
import { ConversationList } from '@/features/copilot/conversation-list';
import { listConversations } from '@/server/ai';
import { requireUser } from '@/server/auth/session';
import { boardPreviews } from '@/server/boards';

export const metadata: Metadata = { title: 'Boards' };

export default async function BoardsPage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Boards" description="Each question opens a board. Its figures are read again whenever you open it." actions={<LinkButton href="/ask">New question</LinkButton>} />
      <Suspense fallback={<SkeletonText lines={6} label="Loading your boards" />}><Lists userId={user.id} /></Suspense>
    </>
  );
}

async function Lists({ userId }: { userId: string }) {
  const [boards, conversations] = await Promise.all([boardPreviews(userId, 200), listConversations(userId, 200)]);
  const drawn = new Set(boards.map((b) => b.conversationId));
  return (
    <>
      <BoardList boards={boards} />
      <ConversationList conversations={conversations.filter((c) => !drawn.has(c.id))} title="Questions without a board" />
    </>
  );
}
