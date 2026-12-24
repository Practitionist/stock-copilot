import { ChartFrame } from '@/components/charts/chart-frame';
import { Treemap } from '@/components/charts/treemap';
import { colorVar, type ChartColor, type ChartTable } from '@/components/charts/types';
import { shortName } from '@/features/company/name';
import { formatDate, formatMoney, formatPercent } from '@/lib/format';
import { byCompany, bySector, type HoldingsMap, type Share } from './spread';

/** The person's own limits are the only thing coloured here. */
const HEALTH: Record<string, { word: string; color: ChartColor }> = {
  INTACT: { word: 'Intact', color: 'up' }, WATCH: { word: 'Watch', color: 'warn' }, BROKEN: { word: 'Broken', color: 'down' },
  DRAFT: { word: 'Not checked', color: 'mute' }, NONE: { word: 'No thesis yet', color: 'mute' },
};
const healthOf = (status: string | null) => HEALTH[status ?? 'NONE'] ?? HEALTH.NONE!;

function Shares({ title, shares }: { title: string; shares: readonly Share[] }) {
  return (
    <div className="min-w-0">
      <h3 className="text-lg">{title}</h3>
      <ul className="mt-1">
        {shares.map((s) => (
          <li key={s.name} className="border-b border-rule py-2">
            <span className="flex justify-between gap-3"><span className="min-w-0 break-words">{s.name}</span><span className="tabular">{formatPercent(s.pct)}</span></span>
            <span aria-hidden className="mt-1 block h-1 bg-sunken"><span className="block h-1 bg-ink-faint" style={{ width: `${Math.min(100, s.pct)}%` }} /></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const money = (currency: string) => (currency === 'INR' ? 'rupee' : 'dollar');

function OneMap({ map, several }: { map: HoldingsMap; several: boolean }) {
  const cost = map.basis === 'cost';
  const of = several ? `Your ${money(map.currency)} holdings` : 'Your holdings';
  const basis = cost ? 'what you paid' : 'value at the last close';
  const largest = map.slices[0];
  const table: ChartTable = {
    caption: `${of} by ${basis}`,
    columns: ['Company', 'Sector', cost ? 'Cost' : 'Value', 'Share', 'Thesis'],
    rows: map.slices.map((s) => ({ label: s.holding.instrument.name, cells: [{ text: s.sector }, { text: formatMoney(s.amount, map.currency, { digits: 0 }), raw: s.amount }, { text: formatPercent((s.amount / map.total) * 100) }, { text: healthOf(s.holding.thesisStatus).word }] })),
  };
  const present = new Set(map.slices.map((s) => healthOf(s.holding.thesisStatus)));
  const states = Object.values(HEALTH).filter((h) => present.has(h));
  return (
    <div className="flex flex-col gap-6">
      <ChartFrame title={`${of} by sector, sized by ${basis}`} table={table} source={{ name: null, asOf: null }} empty={map.slices.length === 0 ? 'No buy price was given for these holdings, and we have no price for them, so there is nothing to size them by.' : null}
        subtitle={cost ? <><strong className="text-ink">Cost, not value.</strong> We have no licensed price for all of these, so the size is what you paid, from your own figures.</>
          : <>At the last close{map.fxAsOf ? `, other currencies converted at the exchange rate of ${formatDate(map.fxAsOf)}` : ''}.</>}
        note={map.left.length ? `Not drawn, because there is no cost to size them by: ${map.left.map((h) => h.instrument.name).join(', ')}.` : undefined}>
        <Treemap label={table.caption} unit="currency" currency={map.currency} tagName="Thesis" groupName="Sector" valueName={cost ? 'Cost' : 'Value'} height={340}
          items={map.slices.map((s) => { const h = healthOf(s.holding.thesisStatus); return { id: s.holding.id, label: shortName(s.holding.instrument), value: s.amount, color: h.color, tag: h.word, group: s.sector }; })} />
        <ul aria-label="What the colours mean" className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">
          {states.map((h) => <li key={h.word} className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: colorVar(h.color) }} />{h.word}</li>)}
        </ul>
      </ChartFrame>
      {largest ? (
        <>
          <p>Largest {several ? `${money(map.currency)} ` : ''}holding: {largest.holding.instrument.name}, <span className="tabular font-semibold">{formatPercent((largest.amount / map.total) * 100)}</span> of {cost ? 'what you paid' : 'the value'}.</p>
          <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
            <Shares title={`Share by sector, ${cost ? 'of cost' : 'of value'}`} shares={bySector(map)} />
            <Shares title={`Share by company, ${cost ? 'of cost' : 'of value'}`} shares={byCompany(map)} />
          </div>
        </>
      ) : null}
    </div>
  );
}

export function HoldingsMaps({ maps }: { maps: readonly HoldingsMap[] }) {
  return <div className="flex flex-col gap-10">{maps.map((m) => <OneMap key={m.currency} map={m} several={maps.length > 1} />)}</div>;
}
