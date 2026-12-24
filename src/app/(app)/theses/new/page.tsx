import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/shell/page-header';
import { LinkButton } from '@/components/ui/button';
import { textLink } from '@/components/ui/styles';
import { ThesisEditor } from '@/features/thesis/editor';
import { toMeasures } from '@/features/thesis/measures';
import { aiReady, startFromRun } from '@/features/thesis/queries';
import { requireUser } from '@/server/auth/session';
import { billingService } from '@/server/billing';
import { marketService } from '@/server/market';

export const metadata: Metadata = { title: 'New thesis' };

export default async function NewThesisPage({ searchParams }: { searchParams: Promise<{ company?: string; run?: string }> }) {
  const [user, query] = await Promise.all([requireUser(), searchParams]);
  const [company, start, ai, allowance] = await Promise.all([
    typeof query.company === 'string' ? marketService.getCompany(query.company) : null, typeof query.run === 'string' ? startFromRun(user.id, query.run) : null, aiReady(user.id), billingService.getAllowance(user.id),
  ]);
  const { used, limit } = allowance.theses;
  if (used >= limit) {
    return (
      <>
        <PageHeader title="New thesis" />
        <div className="max-w-prose space-y-4">
          <p>Your plan tracks up to {limit} theses and you have {used}. Archive one you no longer follow, or change your plan. Archived theses stay readable.</p>
          <div className="flex flex-wrap gap-3"><LinkButton href="/theses">Choose one to archive</LinkButton><LinkButton href="/billing" variant="secondary">See plans</LinkButton></div>
        </div>
      </>
    );
  }
  return (
    <>
      <PageHeader title="New thesis" description={`Write down why, and we will tell you when a reason stops holding. You are using ${used} of ${limit}.`} />
      {start && (start.claims.length > 0 || start.summary) ? <p className="mb-6 max-w-3xl border-l-2 border-rule-strong pl-3 text-ink-soft">{start.claims.length ? 'This draft comes from your question. ' : 'We started you off with the answer you saved. '}Change it to say what you believe. <Link href="/ask" className={textLink}>Back to questions</Link></p> : null}
      <ThesisEditor key={company?.instrument.id} company={company?.instrument ?? null} measures={company ? toMeasures(company) : []} initial={start ?? undefined} aiReady={ai} />
    </>
  );
}
