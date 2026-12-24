import type { PlanView } from '@/contracts';
import { LinkButton } from '@/components/ui/button';
import { formatMinor } from '@/lib/format';
import { planExtras, planLimits } from '@/server/billing/plan-lines';

interface PlanRow {
  id: string; name: string; quickPerMonth: number; deepPerMonth: number; thesisLimit: number; features: unknown;
  prices: { id: string; interval: string; currency: string; amountMinor: number }[];
}

/** Ruled columns rather than cards. The one filled button is the free plan. */
export function PlanColumns({ plans, canSell, signedIn }: { plans: PlanRow[]; canSell: boolean; signedIn: boolean }) {
  return (
    <div className="mt-8 grid border-t border-rule-strong md:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] md:divide-x md:divide-rule">
      {plans.map((plan) => {
        const paid = plan.prices.some((p) => p.amountMinor > 0);
        const features = planExtras(plan.features);
        return (
          <section key={plan.id} aria-labelledby={`plan-${plan.id}`} className="flex flex-col border-b border-rule py-5 md:px-5 md:first:pl-0 md:last:pr-0">
            <h2 id={`plan-${plan.id}`} className="text-2xl">{plan.name}</h2>
            <div className="mt-2 min-h-14">
              {!paid ? <p className="tabular text-2xl">{formatMinor(0, plan.prices[0]?.currency ?? 'INR')}</p>
                : plan.prices.map((p) => <p key={p.id} className="tabular"><span className="text-2xl">{formatMinor(p.amountMinor, p.currency)}</span> <span className="text-ink-soft">a {p.interval === 'YEAR' ? 'year' : 'month'}</span></p>)}
            </div>
            <dl className="mt-3 divide-y divide-rule border-y border-rule text-sm">
              {planLimits({ ...plan, id: plan.id as PlanView['id'] }).map(({ label, value }) => (
                <div key={label} className="flex justify-between gap-3 py-2"><dt className="text-ink-soft">{label}</dt><dd className="tabular font-semibold">{value}</dd></div>
              ))}
            </dl>
            {features.length > 0 ? <ul className="mt-3 list-disc pl-5 text-sm text-ink-soft">{features.map((f) => <li key={f}>{f}</li>)}</ul> : null}
            <div className="mt-auto pt-4">
              {!paid ? <LinkButton href={signedIn ? '/home' : '/signup'} className="w-full">{signedIn ? 'Open app' : 'Start free'}</LinkButton>
                : canSell ? <LinkButton href={signedIn ? '/billing' : '/signup?callbackUrl=%2Fbilling'} variant="secondary" className="w-full">Choose {plan.name}</LinkButton>
                : <p className="text-sm text-ink-faint">Not on sale yet.</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
