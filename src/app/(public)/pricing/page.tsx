import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { EmptyState } from '@/components/data/notes';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { textLink } from '@/components/ui/styles';
import { formatMinor, formatNumber } from '@/lib/format';
import { getSessionUser } from '@/server/auth/session';
import { getCatalogue } from '@/server/billing';
import { log } from '@/server/lib/log';
import { policy } from '@/server/policy';
import { PlanCompare } from './plans';

export const metadata: Metadata = { title: 'Plans and pricing', description: 'Questions, full reports and boards on each plan, with top-ups, cancellation and refunds.' };
export const dynamic = 'force-dynamic';

export default async function PricingPage() {
  const [catalogue, user] = await Promise.all([
    getCatalogue().catch((error: unknown) => { log.error('pricing.catalogue_failed', { error: String(error) }); return null; }),
    getSessionUser(await headers()).catch(() => null),
  ]);
  const { canSellPlans, canChargeForDeepMemo } = policy();
  const topups = catalogue?.topups.filter((p) => p.unit !== 'DEEP' || canChargeForDeepMemo) ?? []; // the same rule as at checkout
  const trial = catalogue !== null && (!catalogue.canBuy || catalogue.testMode);
  return (
    <>
      <h1 className="text-4xl">Plans and pricing</h1>
      <p className="mt-3 max-w-2xl text-ink-soft">Start free. A question gets you a short answer and a board of charts. A full report looks at a company from several sides, and you see its plan before it starts.</p>
      {trial ? (
        <div role="note" className="mt-5 max-w-2xl border-l-4 border-warn bg-warn-wash py-2 pr-3 pl-3">
          <p className="font-semibold">These are test prices</p>
          <p className="text-sm">
            {catalogue.testMode ? 'Payments run in test mode, so no real money is taken. ' : 'No paid plan can be bought right now. '}
            The amounts may change before paid plans open.
            {!canSellPlans ? ' We will not take payment until our SEBI Research Analyst registration or written legal clearance is in place. The free plan works now.' : ''}
          </p>
        </div>
      ) : null}

      {catalogue === null ? (
        <EmptyState className="mt-8" title="Plans could not be loaded">Nothing is being charged. Please try again in a moment.</EmptyState>
      ) : catalogue.plans.length === 0 ? (
        <EmptyState className="mt-8" title="Plans are not published yet">Check back soon. Nothing is being charged.</EmptyState>
      ) : <PlanCompare plans={catalogue.plans} canBuy={catalogue.canBuy} signedIn={Boolean(user)} />}
      {catalogue?.plans.length ? <p className="mt-2 text-sm text-ink-faint">Prices include GST.</p> : null}

      {topups.length ? (
        <section className="mt-14 max-w-2xl">
          <h2 className="mb-1 text-2xl">Top-ups</h2>
          <p className="mb-3 text-ink-soft">For a busy results season, without changing plan.</p>
          <Table stack caption="Top-up packs" hideCaption>
            <THead><Tr><Th>Adds</Th><Th numeric>Valid for</Th><Th numeric>Price</Th></Tr></THead>
            <TBody>
              {topups.map((p) => (
                <Tr key={p.id}>
                  <Th scope="row">{formatNumber(p.quantity)} {p.unit === 'DEEP' ? 'full reports' : 'questions'}</Th>
                  <Td numeric label="Valid for">{formatNumber(p.validDays)} days</Td>
                  <Td numeric label="Price">{formatMinor(p.amountMinor, p.currency)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </section>
      ) : null}

      <div className="doc mt-14">
        <h2>What counts as a question</h2>
        <ul>
          <li>An answer written by AI uses one question from your allowance.</li>
          <li>Changing a board by hand, by a short order such as &ldquo;show ten years&rdquo;, or with a what-if uses none. Neither does an answer that shows only figures.</li>
          <li>A full report uses one report, and only after you start it. Reading its plan is free.</li>
          <li>Adding your own annual report and checking its figures uses none.</li>
        </ul>
        <h2>How allowances work</h2>
        <ul>
          <li>Your plan allowance resets each month. Unused plan allowance does not carry over.</li>
          <li>Top-ups add to it and expire 12 months after purchase. The allowance that expires soonest is used first.</li>
          <li>If most of an answer has to be removed because it could not be checked, it does not count.</li>
          <li>Credits bought before this version stay valid.</li>
        </ul>
        <h2>No plan longer than a year</h2>
        <p>We do not sell multi-year or lifetime plans. SEBI&rsquo;s rules for research analysts limit fees collected in advance to one year, and we follow that now.</p>
        <h2>Cancel any time</h2>
        <p>Cancel from Plan and billing. You keep the paid allowance until the end of the period you paid for, and you are not charged again.</p>
        <h2>Refunds (draft)</h2>
        <p>A duplicate or mistaken charge, or a payment that did not give you what you bought, is returned to the way you paid. For anything else, raise it through the <Link href="/legal/grievance" className={textLink}>grievance page</Link>. Final refund terms are pending legal review and will be published before payments open.</p>
      </div>
    </>
  );
}
