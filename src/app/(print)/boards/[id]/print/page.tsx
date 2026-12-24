import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LinkButton } from '@/components/ui/button';
import { BoardSheet } from '@/features/boards/share/board-sheet';
import { PrintButton } from '@/features/boards/share/print-button';
import { BRAND } from '@/lib/brand';
import { formatDate } from '@/lib/format';
import { requireUser } from '@/server/auth/session';
import { getBoard } from '@/server/boards';
import { AppError } from '@/server/lib/errors';

export const metadata: Metadata = { title: 'Print a board', robots: { index: false } };

/** The owner's own board on paper. It holds everything on the board, private parts too, and says so on screen. */
export default async function PrintBoardPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  const board = await getBoard(user.id, id).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') return null; throw e; });
  if (!board) notFound();
  const personal = board.blocks.some((b) => (b.type === 'note' && b.data?.by === 'PERSON') || /"licence":"USER"/.test(JSON.stringify(b.data)));
  return (
    <main id="main" className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <BoardSheet board={board} subtitle={<>Made with {BRAND.name}. Figures as we held them on {formatDate(new Date())}.</>}
        actions={<><LinkButton href={`/ask/${board.conversationId}`} variant="quiet" size="sm">Back</LinkButton><PrintButton /></>} />
      {personal ? <p className="mt-6 border-l-2 border-warn pl-3 text-sm print:hidden">This PDF holds your own notes or words from your documents. To give the board to someone else, use Share: it leaves those out.</p> : null}
    </main>
  );
}
