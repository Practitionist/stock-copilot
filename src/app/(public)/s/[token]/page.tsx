import { createHash } from 'node:crypto';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { LinkButton } from '@/components/ui/button';
import { BoardSheet } from '@/features/boards/share/board-sheet';
import { OpenCopy } from '@/features/boards/share/open-copy';
import { PrintButton } from '@/features/boards/share/print-button';
import { BRAND } from '@/lib/brand';
import { formatDate } from '@/lib/format';
import { getVisitor } from '@/server/auth/session';
import { openShared } from '@/server/boards/share';
import { clientIp } from '@/server/lib/client-ip';
import { AppError } from '@/server/lib/errors';
import { rateLimit } from '@/server/lib/rate-limit';

/** The title says nothing about the board: it ends up in chat previews and browser histories. */
export const metadata: Metadata = { title: 'Shared board', description: `A research board shared from ${BRAND.name}.`, robots: { index: false, follow: false, noarchive: true }, referrer: 'same-origin' };
/** Read on every visit, so a link that was switched off stops at once. */
export const dynamic = 'force-dynamic';

const PER_MINUTE = 60;

export default async function SharedBoardPage({ params }: { params: Promise<{ token: string }> }) {
  const [{ token }, head] = await Promise.all([params, headers()]);
  // Stored as a hash, like the limit on free memos.
  const who = createHash('sha256').update(clientIp(head)).digest('hex').slice(0, 24);
  try { await rateLimit(`shared-board:${who}`, { max: PER_MINUTE, windowSec: 60 }); } catch (e) {
    if (!(e instanceof AppError) || e.code !== 'RATE_LIMITED') throw e;
    return <div className="mx-auto max-w-prose py-12"><h1 className="text-3xl">Too many visits just now</h1><p className="mt-3 text-ink-soft">Wait a minute, then load the page again.</p></div>;
  }
  const [board, { user }] = await Promise.all([openShared(token), getVisitor(head)]);
  if (!board) notFound();
  const back = encodeURIComponent(`/s/${token}`);
  return (
    <BoardSheet board={board} shared subtitle={<>Shared from {BRAND.name} on {formatDate(board.sharedAt)}. Figures as we hold them today.</>}
      actions={<><PrintButton />{user ? <OpenCopy token={token} /> : <LinkButton href={`/login?callbackUrl=${back}`} prefetch={false} size="sm">Open in {BRAND.name}</LinkButton>}</>} />
  );
}
