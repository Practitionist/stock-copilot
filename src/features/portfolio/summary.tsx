import { DataGapNote } from '@/components/data/notes';
import { Money } from '@/components/data/numbers';
import type { PortfolioView } from '@/contracts';
import { formatDate, formatMoney } from '@/lib/format';
import { partOf, plural } from '@/lib/plural';
import { investedByCurrency } from '@/server/portfolio/merge';

export function Summary({ portfolio }: { portfolio: PortfolioView }) {
  const { holdings, pricedCount } = portfolio;
  const withReason = holdings.filter((h) => h.hasThesis).length;
  const invested = investedByCurrency(holdings);
  const partial = pricedCount > 0 && pricedCount < holdings.length;
  // With no price at all there is no value to head a block with. The holdings table says why, once.
  const anyPrice = holdings.some((h) => h.price !== null);
  const gaps = anyPrice ? portfolio.dataGaps : portfolio.dataGaps.filter((g) => !g.startsWith('No licensed price'));
  // Who is largest is said beside the map, on the same basis as the map.
  const observations = portfolio.observations.filter((o) => !/ is the largest | largest holdings /.test(o));
  return (
    <div className="flex flex-col gap-5">
      <dl className={`grid gap-x-8 ${anyPrice ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        {anyPrice ? <div className="border-b border-rule py-3">
          <dt className="text-ink-soft">{partial ? `Value of ${pricedCount} of ${holdings.length} holdings, at the last close` : 'Value at the last close'}</dt>
          <dd className="text-2xl font-semibold"><Money value={portfolio.totalBase} currency={portfolio.baseCurrency} digits={0} reason="We cannot value any of these holdings. The reasons are below." /></dd>
          {portfolio.fxAsOf ? <dd className="text-[13px] text-ink-faint">Other currencies converted at the exchange rate of {formatDate(portfolio.fxAsOf)}.</dd> : null}
        </div> : null}
        <div className="border-b border-rule py-3">
          <dt className="text-ink-soft">Total invested, at cost. Not today’s value</dt>
          {invested.totals.map((t) => <dd key={t.currency} className="tabular text-2xl font-semibold">{formatMoney(t.amount, t.currency, { digits: 0 })}</dd>)}
          {invested.totals.length === 0 ? <dd>No buy prices were given.</dd>
            : invested.withoutCost > 0 ? <dd className="text-[13px] text-ink-faint">Without {plural(invested.withoutCost, 'holding')} that {invested.withoutCost === 1 ? 'has' : 'have'} no buy price.</dd> : null}
        </div>
        <div className="border-b border-rule py-3">
          <dt className="text-ink-soft">Thesis coverage</dt>
          <dd className="text-lg font-semibold">{partOf(withReason, holdings.length, 'holding')} a written reason</dd>
        </div>
      </dl>
      <DataGapNote gaps={gaps} title="What is left out" />
      {observations.length > 0 ? (
        <div>
          <h3 className="text-lg">What the figures show</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">{observations.map((o) => <li key={o}>{o}</li>)}</ul>
        </div>
      ) : null}
    </div>
  );
}
