import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ChartFrameSkeleton } from '@/components/charts/chart-frame';
import { PageHeader } from '@/components/shell/page-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { textLink } from '@/components/ui/styles';
import { ThesisActions } from '@/features/thesis/actions';
import { CheckTimeline } from '@/features/thesis/check-timeline';
import { Claim } from '@/features/thesis/claim-history';
import { reasonHistory } from '@/features/thesis/history';
import { findThesis, toInputClaims } from '@/features/thesis/queries';
import { ReasonPicture } from '@/features/thesis/reason-picture';
import { formatDate, formatDateTime } from '@/lib/format';
import { requireUser } from '@/server/auth/session';
import { listCheckChanges } from '@/server/thesis';

export const metadata: Metadata = { title: 'Thesis' };

export default async function ThesisPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([requireUser(), params]);
  const changes = listCheckChanges(user.id, id);
  // Asked for beside the thesis. If the page ends early, nobody is left to hear that this failed.
  changes.catch(() => {});
  const thesis = await findThesis(user.id, id);
  if (!thesis) notFound();
  const { instrument } = thesis;
  // The words are shown at once; the charts fill in when their figures arrive.
  const history = reasonHistory([thesis]);
  history.catch(() => {});
  const claims = toInputClaims(thesis);
  return (
    <>
      <PageHeader title={thesis.title} description={<><Link href={`/companies/${encodeURIComponent(instrument.exchange)}/${encodeURIComponent(instrument.symbol)}`} className={textLink}>{instrument.name}</Link> · started {formatDate(thesis.createdAt)}</>} />
      <ThesisActions id={thesis.id} status={thesis.status} checkedAt={thesis.lastCheckedAt ? `Last checked ${formatDateTime(thesis.lastCheckedAt)}.` : ''} />
      {thesis.summary ? (
        <section aria-labelledby="why" className="mt-10 max-w-3xl">
          <h2 id="why" className="text-2xl">What you wrote</h2>
          <blockquote className="mt-2 border-l-2 border-pen pl-4 font-display text-lg leading-relaxed break-words whitespace-pre-wrap">{thesis.summary}</blockquote>
        </section>
      ) : null}
      <section aria-labelledby="claims" className="mt-10">
        <h2 id="claims" className="text-2xl">Your reasons</h2>
        <ol className="mt-2 divide-y divide-rule border-y border-rule">
          {/* Keyed by place, so the keyboard stays where it was even when an edit replaces a reason. */}
          {thesis.claims.map((c, i) => (
            <Claim key={i} claim={c} n={i + 1} picture={(
              <Suspense fallback={<ChartFrameSkeleton height={220} label="Loading the figures" />}>
                <ReasonPicture claim={c} instrument={instrument} history={history} edit={thesis.status === 'ARCHIVED' ? null : { thesisId: thesis.id, claims, index: i }} />
              </Suspense>
            )} />
          ))}
        </ol>
      </section>
      <section aria-labelledby="changes" className="mt-10">
        <h2 id="changes" className="mb-3 text-2xl">What changed, and when</h2>
        <Suspense fallback={<SkeletonText lines={4} label="Loading past checks" />}><Changes changes={changes} /></Suspense>
      </section>
      <p className="mt-8 text-sm text-ink-soft">Checks compare your own limits with reported figures. They are not a recommendation to buy, sell or hold. <Link href={`/ask?company=${encodeURIComponent(instrument.id)}`} className={textLink}>Ask about {instrument.name}</Link></p>
    </>
  );
}
const Changes = async ({ changes }: { changes: ReturnType<typeof listCheckChanges> }) => <CheckTimeline changes={await changes} />;
