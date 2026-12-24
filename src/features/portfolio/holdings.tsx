import Link from 'next/link';
import { Money, Percent } from '@/components/data/numbers';
import { StatusMark } from '@/components/data/status-mark';
import { textLink } from '@/components/ui/styles';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import type { PortfolioView, ThesisStatusValue } from '@/contracts';
import type { Trend } from '@/features/home/figures';
import { TrendPair, TrendTable } from '@/features/home/trends';
import { companyHref } from '@/features/settings/links';
import { formatMoney, formatNumber } from '@/lib/format';
import { EditHolding } from './edit-holding';

/** Company links are not loaded ahead: a screen of thirty would fetch thirty company pages before anyone asked. */
export function Holdings({ portfolio, trends }: { portfolio: PortfolioView; trends: ReadonlyMap<string, Trend | null> }) {
  const noPrice = 'No licensed price for this company yet.';
  const business = portfolio.holdings.some((h) => trends.get(h.instrument.id));
  // Four columns of "Not available" say nothing. They come back as soon as one holding has a price.
  const priced = portfolio.holdings.some((h) => h.price !== null);
  return (
    <>
    {priced ? null : <p className="max-w-prose text-ink-soft">We have no licensed price for any of these companies, so there is no last close, value, share of value or gain to show.</p>}
    <Table stack caption="Holdings" hideCaption>
      <THead>
        <Tr><Th>Company</Th><Th numeric>Quantity</Th><Th numeric>Average cost</Th>{priced ? <><Th numeric>Last close</Th><Th numeric>Value</Th><Th numeric>Share of value</Th><Th numeric>Gain or loss</Th></> : null}<Th>Thesis</Th>{business ? <Th>How the business did</Th> : null}</Tr>
      </THead>
      <TBody>
        {portfolio.holdings.map((h) => (
          <Tr key={h.id}>
            <Th scope="row" className="align-top font-normal">
              <span className="flex items-start justify-between gap-1">
                <span className="min-w-0">
                  <Link href={companyHref(h.instrument)} prefetch={false} className={textLink}>{h.instrument.name}</Link>
                  <span className="block text-[13px] text-ink-faint">{h.instrument.exchange} {h.instrument.symbol}</span>
                </span>
                <EditHolding portfolioId={portfolio.id} holding={h} />
              </span>
            </Th>
            <Td numeric label="Quantity">{formatNumber(h.quantity, 4)}</Td>
            <Td numeric label="Average cost">{formatMoney(h.avgCost, h.instrument.currency, { digits: 2 })}</Td>
            {priced ? (
              <>
                <Td numeric label="Last close"><Money value={h.price} currency={h.instrument.currency} digits={2} reason={noPrice} /></Td>
                <Td numeric label="Value">
                  <span>
                    <Money value={h.value} currency={h.instrument.currency} digits={0} reason={noPrice} />
                    {h.valueBase !== null && h.instrument.currency !== portfolio.baseCurrency ? <span className="block text-[13px] text-ink-faint">{formatMoney(h.valueBase, portfolio.baseCurrency, { digits: 0 })}</span> : null}
                  </span>
                </Td>
                <Td numeric label="Share of value"><Percent value={h.weightPct} reason={h.price === null ? noPrice : 'No exchange rate to convert this holding.'} /></Td>
                <Td numeric label="Gain or loss"><Percent value={h.gainPct} tone reason={h.price === null ? noPrice : 'There is no buy cost to compare with.'} /></Td>
              </>
            ) : null}
            <Td label="Thesis">
              {h.thesisStatus ? <StatusMark status={h.thesisStatus as ThesisStatusValue} />
                : <Link href={`/theses/new?company=${encodeURIComponent(h.instrument.id)}`} prefetch={false} className={textLink}>Write why you own it</Link>}
            </Td>
            {business ? (
              <Td label="How the business did" className="max-sm:!block max-sm:!text-left">
                {trends.get(h.instrument.id) ? <TrendPair name={h.instrument.name} trend={trends.get(h.instrument.id)!} /> : <span className="text-[13px] text-ink-faint">No yearly figures yet</span>}
              </Td>
            ) : null}
          </Tr>
        ))}
      </TBody>
    </Table>
    <TrendTable caption="Revenue and net profit of your holdings" companies={portfolio.holdings.map((h) => ({ name: h.instrument.name, trend: trends.get(h.instrument.id) ?? null }))} />
    </>
  );
}
