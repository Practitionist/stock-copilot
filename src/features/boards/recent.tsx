import Link from 'next/link';
import { textLink } from '@/components/ui/styles';
import { followedIds, recentFilings } from '@/features/inbox/queries';
import { companyHref } from '@/features/settings/links';
import { formatDate } from '@/lib/format';
import { boardPreviews } from '@/server/boards';
import { MiniBoard, pictureWords } from './mini-board';

/** The last few boards, each with its own first chart in small. Nothing at all for someone new. */
export async function RecentBoards({ userId }: { userId: string }) {
  const boards = await boardPreviews(userId, 3);
  if (!boards.length) return null;
  return (
    <section aria-labelledby="recent-boards" className="mt-12">
      <div className="flex items-baseline justify-between gap-3"><h2 id="recent-boards" className="text-lg">Your recent boards</h2><Link href="/boards" className={`${textLink} inline-flex min-h-11 items-center text-sm sm:min-h-0`}>All boards</Link></div>
      <ul className="mt-3 grid grid-cols-1 gap-x-6 sm:grid-cols-3">
        {boards.map((b) => (
          <li key={b.id} className="border-t border-rule sm:border-0">
            <Link href={`/ask/${b.conversationId}?view=board`} className="group flex items-center gap-4 py-3 sm:block sm:py-0">
              <span className="block w-24 shrink-0 sm:mb-2 sm:w-auto sm:border-b sm:border-rule"><MiniBoard picture={b.picture} /></span>
              <span className="min-w-0"><span className="block truncate font-semibold group-hover:underline">{b.title}</span><span className="line-clamp-2 text-[13px] text-ink-soft">{pictureWords(b)}</span></span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One quiet line about companies the person follows. Absent when nothing was filed lately. */
export async function NewFilings({ userId }: { userId: string }) {
  const filings = await recentFilings(await followedIds(userId), 3);
  if (!filings.length) return null;
  return (
    <section aria-labelledby="new-filings" className="mt-10 border-t border-rule pt-3 text-sm">
      <h2 id="new-filings" className="font-sans text-sm font-semibold">New from companies you follow</h2>
      <ul className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-ink-soft">
        {filings.map((f) => <li key={f.id} className="min-w-0"><Link href={companyHref(f.company)} className={`${textLink} inline-flex min-h-11 items-center sm:min-h-6`}>{f.company.name}</Link>, {f.title}, {formatDate(f.date)}</li>)}
      </ul>
    </section>
  );
}
