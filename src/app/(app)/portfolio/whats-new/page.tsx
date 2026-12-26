import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { TooManyViews } from '@/components/shell/too-many-views';
import { LinkButton } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import { textLink } from '@/components/ui/styles';
import { shortName } from '@/features/company/name';
import { AddReport } from '@/features/documents/add-report';
import { CompanyNewsSection } from '@/features/whats-new/company-news';
import { Seen } from '@/features/whats-new/seen';
import { list } from '@/lib/board/rules';
import { formatDateTime } from '@/lib/format';
import { plural } from '@/lib/plural';
import { requireUser } from '@/server/auth/session';
import { db } from '@/server/db';
import { uploadMode } from '@/server/filings/upload-mode';
import { tooManyViews } from '@/server/lib/rate-limit';
import { whatsNew } from '@/server/whats-new';

export const metadata: Metadata = { title: 'What’s new' };

export default async function WhatsNewPage() {
  const user = await requireUser(), wait = await tooManyViews(user.id);
  if (wait) return <TooManyViews title="What’s new" wait={wait} />;
  return (
    <>
      <PageHeader title="What’s new" description="What changed for the companies you own, watch or wrote a reason for, in the order of your own lists. Put together by code from the reports and figures we hold. No prices and no advice." />
      <Suspense fallback={<SkeletonText lines={8} label="Looking for what is new" />}><News userId={user.id} /></Suspense>
    </>
  );
}

async function News({ userId }: { userId: string }) {
  const [news, preference] = await Promise.all([whatsNew(userId), db.userPreference.findUnique({ where: { userId }, select: { digest: true } })]);
  const { companies, since, left } = news, uploads = uploadMode().available;
  if (!companies.length) return <EmptyState title="Nothing to follow yet" action={<div className="flex flex-wrap gap-2"><LinkButton href="/portfolio">Add what you own</LinkButton><LinkButton href="/watchlists" variant="secondary">Watch a company</LinkButton></div>}>Add a company you own, or watch one. This page then tells you what changed since you last looked.</EmptyState>;
  const fresh = companies.filter((c) => c.items.length), quiet = companies.filter((c) => !c.items.length && !c.noFigures), bare = companies.filter((c) => c.noFigures);
  return (
    <>
      <p className="mb-6 max-w-prose">
        {since === null ? <>This is your first look. So you see how the newest year of each company compares with the year before. <strong>From the next visit on, you see only what came after this one.</strong></>
          : fresh.length ? <><strong>{plural(fresh.length, 'company has', 'companies have')} something new</strong> since you last looked on {formatDateTime(since)}.</> : <><strong>Nothing new</strong> since you last looked on {formatDateTime(since)}.</>}
      </p>
      {fresh.map((c) => <CompanyNewsSection key={c.instrument.id} news={c} joined={since !== null && c.first} />)}
      {quiet.length ? <section aria-labelledby="quiet" className="border-t border-rule-strong py-6"><h2 id="quiet" className="text-xl">Nothing new</h2><p className="mt-1 max-w-prose">{list(quiet.map((c) => shortName(c.instrument)))}.</p></section> : null}
      {bare.length ? (
        <section aria-labelledby="bare" className="border-t border-rule-strong py-6">
          <h2 id="bare" className="text-xl">Companies we have no figures for</h2>
          <p className="mt-1 mb-3 max-w-prose text-ink-soft">We cannot tell you what changed in their accounts.{uploads ? ' Once you add an annual report and confirm its figures, they are part of this page. Only you see them.' : ''}</p>
          <AddReport companies={bare.map((c) => ({ id: c.instrument.id, name: shortName(c.instrument) }))} from={null} uploads={uploads} />
        </section>
      ) : null}
      {left ? <p className="border-t border-rule py-4 text-ink-soft">This page has room for 100 companies. {plural(left, 'other company', 'other companies')} at the end of your lists {left === 1 ? 'is' : 'are'} not checked here.</p> : null}
      {preference?.digest ? null : <p className="border-t border-rule py-4 text-sm text-ink-soft">Would you like a note in your inbox when something is new, at most once a week? Switch it on in <Link href="/settings" className={textLink}>Settings</Link>.</p>}
      <Seen companies={companies.map((c) => ({ id: c.instrument.id, state: c.state }))} />
    </>
  );
}
