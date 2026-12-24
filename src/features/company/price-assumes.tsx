import Link from 'next/link';
import { AsOf } from '@/components/data/as-of';
import { DataGapNote } from '@/components/data/notes';
import { PriceChart } from '@/components/data/price-chart';
import { textLink } from '@/components/ui/styles';
import type { CompanyView } from '@/contracts';
import { formatMetric, formatMoney, formatPercent } from '@/lib/format';

/** Turns the price into the growth it needs. States the assumption; never says whether it is right. */
export function PriceAssumes({ company, bars }: { company: CompanyView; bars: { date: string; open: number; high: number; low: number; close: number; volume: number }[] }) {
  const { quote, instrument } = company;
  const find = (key: string) => company.metrics.find((m) => m.definition.key === key);
  const implied = find('implied_fcf_growth')?.latest;
  if (!quote) {
    return (
      <DataGapNote title="Not available" gaps={`${company.quoteUnavailableReason ?? 'We do not have a price for this company.'} Without a price we cannot work out what it assumes, and we do not guess one.`} />
    );
  }
  const past = ['revenue_cagr_3y', 'revenue_cagr_5y', 'profit_cagr_3y'].flatMap((k) => { const s = find(k); return s?.latest?.value == null ? [] : [{ key: k, label: s.definition.label, value: s.latest.value }]; });
  const multiples = ['market_cap', 'pe', 'pb', 'fcf_yield'].flatMap((k) => { const s = find(k); return s?.latest?.value == null ? [] : [{ key: k, label: s.definition.label, plain: s.definition.plain, text: formatMetric(s.latest, s.definition.unit) }]; });
  return (
    <div className="space-y-4">
      {implied?.value != null ? (
        <p className="max-w-prose text-lg">At the closing price of {formatMoney(quote.price, instrument.currency)}, the market is counting on free cash flow growing about <strong className="tabular">{formatPercent(implied.value)}</strong> a year for ten years.</p>
      ) : <DataGapNote title="Growth in the price is not available" gaps={implied?.reason ?? 'We do not have the cash flow figures this needs.'} />}
      {implied?.value != null && past.length > 0 ? (
        <div>
          <p className="text-ink-soft">For comparison, what the company has done:</p>
          <dl className="mt-1 max-w-md divide-y divide-rule border-y border-rule">{past.map((p) => <div key={p.key} className="flex justify-between gap-4 py-2"><dt>{p.label}</dt><dd className="tabular">{formatPercent(p.value)}</dd></div>)}</dl>
        </div>
      ) : null}
      {multiples.length > 0 ? <dl className="grid gap-x-8 sm:grid-cols-2">{multiples.map((m) => <div key={m.key} className="flex justify-between gap-4 border-b border-rule py-2"><dt>{m.label}<span className="block text-[13px] text-ink-faint">{m.plain}</span></dt><dd className="tabular whitespace-nowrap">{m.text}</dd></div>)}</dl> : null}
      <p className="text-sm text-ink-soft">This is arithmetic, not a forecast or a view on the price. <Link href="/methodology" className={textLink}>How it is worked out</Link></p>
      {bars.length > 1 ? <PriceChart bars={bars} label={`${instrument.name}, daily closing prices`} currency={instrument.currency} /> : null}
      <AsOf date={quote.provenance.asOf} label="Closing price of" source={quote.provenance.source} sourceUrl={quote.provenance.sourceUrl} />
    </div>
  );
}
