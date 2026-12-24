import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { PackForm, PlanForm, PriceForm } from '@/features/admin/plan-forms';
import { Section } from '@/features/settings/parts';
import { listAllPlans } from '@/server/admin';
import { requireUser } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Plans' };

export default async function PlansPage() {
  await requireUser(['business_admin']);
  const { plans, packs } = await listAllPlans();
  return (
    <>
      <PageHeader title="Plans and top-ups" description="Changes apply to new purchases and new months. Every change is recorded with its reason." />
      {plans.map((plan) => (
        <Section key={plan.id} title={plan.name}>
          <div className="grid gap-8 lg:grid-cols-2">
            <PlanForm plan={{ ...plan, features: Array.isArray(plan.features) ? plan.features.map(String) : [] }} />
            <div className="flex flex-col gap-6">{plan.prices.filter(() => plan.id !== 'free').map((price) => <PriceForm key={price.id} price={price} planName={plan.name} />)}</div>
          </div>
        </Section>
      ))}
      <Section title="Top-ups">
        {packs.map((pack) => (
          <details key={pack.id} className="border-b border-rule">
            <summary className="flex min-h-11 cursor-pointer items-center font-semibold">{pack.name}{pack.active ? '' : ' (off sale)'}</summary>
            <div className="max-w-xl pb-4"><PackForm pack={pack} /></div>
          </details>
        ))}
        <details className="border-b border-rule">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Add a top-up</summary>
          <div className="max-w-xl pb-4"><PackForm /></div>
        </details>
      </Section>
    </>
  );
}
