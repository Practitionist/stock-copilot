import type { ReactNode } from 'react';
import { LinkButton } from '@/components/ui/button';
import type { PlanView } from '@/contracts';
import { formatMinor, formatNumber } from '@/lib/format';
import { planExtras, planLimits } from '@/server/billing/plan-lines';
import { inPractice, squares, yearlySaving } from './allowance';

const paid = (p: PlanView) => p.prices.some((x) => x.amountMinor > 0);

function Price({ plan }: { plan: PlanView }) {
  const month = plan.prices.find((p) => p.interval === 'MONTH');
  const year = plan.prices.find((p) => p.interval === 'YEAR');
  if (!paid(plan)) return <><p className="tabular text-3xl">{formatMinor(0, plan.prices[0]?.currency ?? 'INR')}</p><p className="text-sm text-ink-soft">No card needed</p></>;
  const saved = year ? yearlySaving(month?.amountMinor, year.amountMinor) : 0;
  return (
    <>
      {month ? <p className="tabular"><span className="text-3xl">{formatMinor(month.amountMinor, month.currency)}</span> <span className="text-ink-soft">a month</span></p> : null}
      {year ? <p className="tabular text-sm text-ink-soft">or {formatMinor(year.amountMinor, year.currency)} a year{saved > 0 ? `, ${formatMinor(saved, year.currency)} less than twelve months` : ''}</p> : null}
    </>
  );
}

/** One measure: the number in words and figures, with a picture drawn to the same scale in every column. */
function Measure({ label, value, note, children }: { label: string; value: string; note: string; children?: ReactNode }) {
  return (
    <div className="border-t border-rule py-4">
      <p className="text-sm text-ink-soft">{label}</p>
      <p className="mt-0.5"><span className="tabular text-2xl font-semibold">{value}</span> <span className="text-sm text-ink-soft">{note}</span></p>
      <div aria-hidden className="mt-2">{children}</div>
    </div>
  );
}

const Bar = ({ share }: { share: number }) => (
  <span className="block h-3 rounded-[2px] bg-sunken"><span className="viz-grow-x block h-full rounded-[2px] bg-viz-1" style={{ width: share > 0 ? `max(3px, ${share * 100}%)` : 0 }} /></span>
);

/** A little page for each deep memo. Empty outlines show what the largest plan holds. */
function Pages({ count, max }: { count: number; max: number }) {
  return (
    <span className="grid w-fit grid-cols-6 gap-1.5">
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`flex h-8 w-6 flex-col gap-1 rounded-[2px] border px-1 pt-1.5 ${i < count ? 'border-viz-4 bg-viz-4' : 'border-dashed border-rule-strong'}`}>
          {i < count ? <><span className="h-px bg-paper" /><span className="h-px bg-paper" /><span className="h-px w-2/3 bg-paper" /></> : null}
        </span>
      ))}
    </span>
  );
}

function Squares({ count }: { count: number }) {
  const { filled } = squares(count);
  return (
    <span className="grid w-fit grid-cols-20 gap-[3px]">
      {Array.from({ length: 100 }, (_, i) => <span key={i} className={`size-2.5 rounded-[2px] ${i < filled ? 'bg-viz-3' : 'bg-sunken outline outline-rule -outline-offset-1'}`} />)}
    </span>
  );
}

/** Ruled columns whose rows line up, so the plans can be read across. The one filled button is the free plan. */
export function PlanCompare({ plans, canBuy, signedIn }: { plans: PlanView[]; canBuy: boolean; signedIn: boolean }) {
  const maxQuick = Math.max(1, ...plans.map((p) => p.quickPerMonth));
  const maxDeep = Math.max(0, ...plans.map((p) => p.deepPerMonth));
  const each = squares(Math.max(0, ...plans.map((p) => p.thesisLimit))).each;
  return (
    <>
      <div className="mt-8 grid gap-x-8 md:grid-cols-3">
        {plans.map((plan) => {
          const deep = planLimits(plan).find((l) => l.label === 'Deep memos')!.value;
          return (
            <section key={plan.id} aria-labelledby={`plan-${plan.id}`} className="mb-10 grid content-start border-t-2 border-ink pt-3 md:row-span-6 md:grid-rows-subgrid">
              <h2 id={`plan-${plan.id}`} className="text-2xl">{plan.name}</h2>
              <div className="min-h-20 py-1"><Price plan={plan} /></div>
              <div className="pb-4">
                {!paid(plan) ? <LinkButton href={signedIn ? '/home' : '/signup'} className="w-full">{signedIn ? 'Open app' : 'Start free'}</LinkButton>
                  : canBuy ? <LinkButton href={signedIn ? '/billing' : '/signup?callbackUrl=%2Fbilling'} variant="secondary" className="w-full">Choose {plan.name}</LinkButton>
                  : <p className="flex min-h-11 items-center justify-center border border-dashed border-rule-strong text-sm text-ink-faint">Not on sale yet</p>}
              </div>
              <Measure label="Quick answers a month" value={formatNumber(plan.quickPerMonth)} note={inPractice(plan.quickPerMonth)}>
                <Bar share={plan.quickPerMonth / maxQuick} />
              </Measure>
              <Measure label="Deep memos" value={deep} note="">
                {maxDeep > 0 ? <Pages count={plan.deepPerMonth} max={maxDeep} /> : null}
              </Measure>
              <Measure label="Companies you can track a thesis on" value={formatNumber(plan.thesisLimit)} note={plan.thesisLimit === 1 ? 'thesis' : 'theses'}>
                <Squares count={plan.thesisLimit} />
              </Measure>
            </section>
          );
        })}
      </div>
      <p className="text-sm text-ink-faint">Bars and squares use one scale across the plans{each > 1 ? `; each square is ${each} theses` : '; each square is one thesis'}.</p>
      <div className="mt-6 grid gap-x-8 gap-y-4 md:grid-cols-3">
        {plans.map((p) => {
          const rest = planExtras(p.features);
          return (
            <div key={p.id} className={rest.length ? undefined : 'max-md:hidden'}>
              {rest.length ? <><h3 className="text-lg">Also in {p.name}</h3><ul className="mt-1 list-disc pl-5 text-sm text-ink-soft">{rest.map((f) => <li key={f}>{f}</li>)}</ul></> : null}
            </div>
          );
        })}
      </div>
    </>
  );
}
