import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { getBoard } from '@/server/boards';
import { devPagesAllowed } from '../../allowed';
import { BoardParts } from './parts';

export const metadata: Metadata = { title: 'Board parts', robots: { index: false } };

/** Scenario, plan and share as they work on a real board: sign in, then open /dev/ui/boards?board=<id>. Without one, only the plan is shown. */
export default async function BoardPartsPage({ searchParams }: { searchParams: Promise<{ board?: string }> }) {
  await connection();
  if (!devPagesAllowed()) notFound();
  const [{ board: id }, user] = await Promise.all([searchParams, headers().then(getSessionUser)]);
  const board = id && user ? await getBoard(user.id, id) : null;
  return <main id="main" className="isolate mx-auto max-w-4xl space-y-10 px-4 py-8"><BoardParts initial={board} /></main>;
}
