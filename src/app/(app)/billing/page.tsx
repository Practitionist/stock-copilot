import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { SkeletonText } from '@/components/ui/skeleton';
import { AllowancePanel } from '@/features/billing/allowance-panel';
import { CancelPlan } from '@/features/billing/cancel-plan';
import { Payments, UsageHistory } from '@/features/billing/history';
import { PlanChoices, Topups } from '@/features/billing/plans';
import { Section } from '@/features/settings/parts';
import { formatDate } from '@/lib/format';
import { requireUser } from '@/server/auth/session';
import { billingService } from '@/server/billing';
import { getCatalogue, listPayments } from '@/server/billing/catalogue';
import { listUsage } from '@/server/billing/ledger';
import { currentSubscription } from '@/server/billing/subscriptions';
import { db } from '@/server/db';

export const metadata: Metadata = { title: 'Plan and billing' };

export default async function BillingPage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Plan and billing" description="What you can use, what you have used, and what you have paid." />
      <Suspense fallback={<SkeletonText lines={7} label="Loading your plan" />}><Billing userId={user.id} /></Suspense>
    </>
  );
}

async function Billing({ userId }: { userId: string }) {
  const [allowance, catalogue, payments, usage, subscription, refs] = await Promise.all([
    billingService.getAllowance(userId), getCatalogue(), listPayments(userId), listUsage(userId, undefined, 25), currentSubscription(db, userId),
    db.payment.findMany({ where: { userId }, select: { id: true, refId: true } }),
  ]);
  const planName = catalogue.plans.find((p) => p.id === allowance.planId)?.name ?? allowance.planId;
  const itemNames = new Map<string, string>([
    ...catalogue.plans.flatMap((p) => p.prices.map((x): [string, string] => [x.id, `${p.name}, ${x.interval === 'YEAR' ? 'yearly' : 'monthly'}`])),
    ...catalogue.topups.map((t): [string, string] => [t.id, t.name]),
  ]);
  const names = Object.fromEntries(refs.flatMap((r) => { const n = itemNames.get(r.refId); return n ? [[r.id, n]] : []; }));

  return (
    <>
      {catalogue.testMode && catalogue.canBuy ? (
        <p className="mb-6 border border-warn bg-warn-wash px-3 py-2 text-sm"><Badge tone="warn">Test mode</Badge> Payments here are a rehearsal. No money moves, and real cards will not work.</p>
      ) : null}
      <Section title="Your allowance">
        <AllowancePanel allowance={allowance} planName={planName} />
        {subscription && !subscription.cancelAtPeriodEnd ? (
          <div><CancelPlan planName={planName} accessUntil={subscription.currentPeriodEnd?.toISOString() ?? null} /></div>
        ) : null}
        {subscription?.cancelAtPeriodEnd && subscription.currentPeriodEnd ? (
          <p className="text-sm">Your plan is cancelled. You keep it until {formatDate(subscription.currentPeriodEnd)}, and you will not be charged again.</p>
        ) : null}
      </Section>
      <Section title="Plans" description="Prices include GST. You can cancel at any time and keep what you paid for until the period ends.">
        {catalogue.cannotBuyReason ? <p className="border-l-2 border-warn pl-3">{catalogue.cannotBuyReason}</p> : null}
        <PlanChoices catalogue={catalogue} currentPlanId={allowance.planId} />
      </Section>
      {catalogue.canBuy && catalogue.topups.length > 0 ? (
        <Section title="Top-ups" description="Extra answers on top of your plan.">
          <Topups topups={catalogue.topups} testMode={catalogue.testMode} />
        </Section>
      ) : null}
      <Section title="Usage"><UsageHistory rows={usage.rows} />{usage.nextCursor ? <p className="text-sm text-ink-soft">Showing the latest 25. Download all of it from the privacy page.</p> : null}</Section>
      <Section title="Payments"><Payments payments={payments} names={names} /></Section>
    </>
  );
}
