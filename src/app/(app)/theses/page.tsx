import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { TooManyViews } from '@/components/shell/too-many-views';
import { LinkButton } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import { textLink } from '@/components/ui/styles';
import type { AllowanceView, ThesisView } from '@/contracts';
import { ExampleReason } from '@/features/thesis/example';
import { reasonHistory } from '@/features/thesis/history';
import { MarksKey } from '@/features/thesis/reason-marks';
import { ThesisList } from '@/features/thesis/thesis-list';
import { requireUser } from '@/server/auth/session';
import { tooManyViews } from '@/server/lib/rate-limit';
import { billingService } from '@/server/billing';
import { listTheses } from '@/server/thesis';

export const metadata: Metadata = { title: 'Theses' };

export default async function ThesesPage() {
  const user = await requireUser();
  const wait = await tooManyViews(user.id);
  if (wait) return <TooManyViews title="Your theses" wait={wait} />;
  const loading = Promise.all([listTheses(user.id, { includeArchived: true }), billingService.getAllowance(user.id)]);
  return (
    <>
      <PageHeader title="Your theses" description="Why you own each company, checked against every new result." actions={<Suspense fallback={null}><WriteLink loading={loading} /></Suspense>} />
      <Suspense fallback={<SkeletonText lines={6} label="Loading your theses" />}><Theses loading={loading} /></Suspense>
    </>
  );
}
type Loading = Promise<[ThesisView[], AllowanceView]>;
async function WriteLink({ loading }: { loading: Loading }) {
  const [all, { theses }] = await loading;
  return all.some((t) => t.status !== 'ARCHIVED') && theses.used < theses.limit ? <LinkButton href="/theses/new">Write a thesis</LinkButton> : null;
}
async function Theses({ loading }: { loading: Loading }) {
  const [all, allowance] = await loading;
  const active = all.filter((t) => t.status !== 'ARCHIVED'), waiting = active.filter((t) => t.status === 'DRAFT').length, archived = all.filter((t) => t.status === 'ARCHIVED');
  const { used, limit } = allowance.theses;
  const full = used >= limit;
  // The strips are shown at once; the marks fill in when the figures arrive.
  const history = reasonHistory(all);
  history.catch(() => {});
  const measured = active.some((t) => t.claims.some((c) => c.metricKey));
  return (
    <>
      {active.length > 0 ? (
        <>
          <ThesisList theses={active} history={history} />
          {measured ? <MarksKey /> : null}
          <p className="mt-3 text-sm text-ink-soft">{used > limit ? `You are tracking ${used} theses. Your plan covers ${limit}, so you can add another after you archive ${used - limit + 1}` : `You are tracking ${used} of ${limit}.${full ? ' Archive one to add another' : ''}`}{full ? <>, or <Link href="/billing" className={textLink}>see plans</Link>.</> : null}{waiting > 0 ? ` ${waiting === 1 ? 'One thesis has' : `${waiting} theses have`} nothing to check yet and ${waiting === 1 ? 'does' : 'do'} not count.` : ''}</p>
        </>
      ) : (
        <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <EmptyState title="Write down one reason you own a company" action={<LinkButton href="/theses/new">Write a thesis</LinkButton>}>
          A thesis is your own words plus a few limits, such as &ldquo;operating margin stays above 15%&rdquo;. When a new result arrives we check each one and tell you which still hold.
        </EmptyState>
        <ExampleReason />
        </div>
      )}
      {archived.length > 0 ? <details className="mt-8"><summary className="min-h-11 cursor-pointer py-3 font-semibold">Archived ({archived.length})</summary><ThesisList theses={archived} history={history} /></details> : null}
    </>
  );
}
