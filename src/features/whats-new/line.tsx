import Link from 'next/link';
import { textLink } from '@/components/ui/styles';
import { plural } from '@/lib/plural';
import { countNews, whatsNew } from '@/server/whats-new';

/** One line that leads to "What's new". Reading it here does not count as having looked. Without an answer the way there stays open. */
export async function WhatsNewLine({ userId }: { userId: string }) {
  const news = await whatsNew(userId).catch(() => null), n = news ? countNews(news).companies : 0;
  if (news && !news.companies.length) return null;
  const text = !news || news.since === null ? 'See what changed in the newest year of your companies.' : n ? `${plural(n, 'of your companies has', 'of your companies have')} something new since you last looked.` : 'Nothing new since you last looked.';
  return <p className="mb-6 border-l-2 border-pen pl-3">{text} <Link href="/portfolio/whats-new" prefetch={false} className={`font-semibold ${textLink}`}>What’s new</Link></p>;
}
