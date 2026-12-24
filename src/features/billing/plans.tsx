import type { PlanView, TopupView } from '@/contracts';
import { formatMinor, formatNumber } from '@/lib/format';
import type { Catalogue } from '@/server/billing/catalogue';
import { planLimits } from '@/server/billing/plan-lines';
import { CheckoutButton } from './checkout';

const PER = { MONTH: 'month', YEAR: 'year' } as const;

/** The limits we enforce, then whatever else the catalogue says about the plan. */
function Limits({ plan }: { plan: PlanView }) {
  const lines = [...planLimits(plan).map((l) => l.line), ...plan.features];
  return <ul className="mt-2 space-y-1 text-sm">{lines.map((l) => <li key={l}>{l}</li>)}</ul>;
}

/** Prices and limits come from the database, so an admin change shows here without a release. */
export function PlanChoices({ catalogue, currentPlanId }: { catalogue: Catalogue; currentPlanId: string }) {
  return (
    <div className="grid gap-x-8 md:grid-cols-3">
      {catalogue.plans.map((plan) => (
        <div key={plan.id} className="flex flex-col border-t border-rule-strong py-4">
          <h3 className="text-xl">{plan.name}{plan.id === currentPlanId ? <span className="font-sans text-sm font-normal text-ink-soft"> (your plan)</span> : null}</h3>
          <p className="tabular mt-1">
            {plan.prices.some((p) => p.amountMinor > 0)
              ? plan.prices.map((p) => <span key={p.id} className="block">{formatMinor(p.amountMinor, p.currency)} a {PER[p.interval]}</span>)
              : <span className="block">₹0</span>}
          </p>
          <Limits plan={plan} />
          {catalogue.canBuy ? (
            <div className="mt-4 flex flex-col gap-2">
              {plan.prices.filter((p) => p.amountMinor > 0).map((price) => (
                <CheckoutButton key={price.id} item={{ purpose: 'SUBSCRIPTION', priceId: price.id }} testMode={catalogue.testMode}
                  label={`${plan.id === currentPlanId ? 'Renew' : 'Choose'} ${plan.name}, ${price.interval === 'YEAR' ? 'yearly' : 'monthly'}`}
                  description={`${plan.name}, ${price.interval === 'YEAR' ? 'one year' : 'monthly'}`} />
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function Topups({ topups, testMode }: { topups: TopupView[]; testMode: boolean }) {
  return (
    <ul>
      {topups.map((pack) => (
        <li key={pack.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-rule py-3">
          <span className="min-w-0">
            <span className="font-semibold">{pack.name}</span>
            <span className="tabular block text-sm text-ink-soft">{formatMinor(pack.amountMinor, pack.currency)} · valid for {formatNumber(pack.validDays, 0)} days</span>
          </span>
          <CheckoutButton item={{ purpose: 'TOPUP', packId: pack.id }} label={`Buy ${pack.name}`} description={pack.name} testMode={testMode} />
        </li>
      ))}
    </ul>
  );
}
