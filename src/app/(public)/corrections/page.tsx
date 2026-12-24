import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/data/notes';
import { Badge } from '@/components/ui/badge';
import { textLink } from '@/components/ui/styles';
import { formatDate } from '@/lib/format';
import { db } from '@/server/db';
import { log } from '@/server/lib/log';

export const metadata: Metadata = { title: 'Corrections', description: 'Errors we have found in figures, answers or checks, and when they were fixed.' };
export const dynamic = 'force-dynamic';

const load = () => db.correction.findMany({ where: { published: true }, orderBy: { occurredAt: 'desc' }, take: 100 })
  .catch((error: unknown) => { log.error('corrections.load_failed', { error: String(error) }); return null; });

export default async function CorrectionsPage() {
  const items = await load();
  const open = items?.filter((c) => !c.fixedAt).length ?? 0;
  return (
    <div className="max-w-3xl">
      <h1 className="text-4xl">Corrections</h1>
      <p className="mt-3 text-ink-soft">When a figure, an answer or a check is wrong in a way that could have misled someone, we record it here.</p>
      <p className="mt-2 text-ink-soft">Found an error? <Link href="/legal/grievance" className={textLink}>Tell us through the grievance page</Link>.</p>
      {items === null ? (
        <EmptyState className="mt-8" title="Corrections could not be loaded">This does not mean there are none. Please try again in a moment.</EmptyState>
      ) : items.length === 0 ? (
        <EmptyState className="mt-8" title="No corrections have been published">This does not mean there are no errors.</EmptyState>
      ) : (
        <>
          <p className="mt-8 border-b-2 border-ink pb-2 font-semibold">{items.length === 1 ? '1 correction' : `${items.length} corrections`}{open ? `, ${open} not fixed yet` : ', all fixed'}</p>
          {/* A dated margin line, newest first. */}
          <ol>
            {items.map((c) => (
              <li key={c.id} className="grid gap-x-8 gap-y-2 border-b border-rule py-5 sm:grid-cols-[9rem_minmax(0,1fr)]">
                <p className="flex flex-wrap items-center gap-2 text-sm text-ink-soft sm:flex-col sm:items-start">
                  <span className="tabular">{formatDate(c.occurredAt)}</span>
                  {c.fixedAt ? <Badge tone="up">Fixed {formatDate(c.fixedAt)}</Badge> : <Badge tone="warn">Not fixed yet</Badge>}
                </p>
                <div className="min-w-0 break-words">
                  <h2 className="text-xl">{c.title}</h2>
                  <p className="mt-2 whitespace-pre-line">{c.description}</p>
                  {c.affected ? <p className="mt-2 text-sm text-ink-soft">Affected: {c.affected}</p> : null}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
