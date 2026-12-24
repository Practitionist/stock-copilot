import Link from 'next/link';
import { CompareBar } from '@/components/charts/compare-bar';
import { Sparkline } from '@/components/charts/sparkline';
import { colorVar, type ChartColor } from '@/components/charts/types';
import { securityTypes } from '@/lib/security-type';
import { formatByUnit, formatPeriod } from '@/lib/format';
import type { Company } from './queries';
import { bySector, sectorColor, type Trend } from './view';

const COLUMNS = 'lg:grid-cols-[minmax(0,1fr)_12rem_12rem_10rem] lg:gap-x-6';
const href = (i: Company) => `/companies/${encodeURIComponent(i.exchange)}/${encodeURIComponent(i.symbol)}`;

function TrendCell({ label, name, trend, currency, color }: { label: string; name: string; trend: Trend; currency: 'INR' | 'USD' | null; color: ChartColor }) {
  const known = currency !== null;
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-ink-faint lg:sr-only">{label}</p>
      <p className="tabular font-semibold">{known ? formatByUnit(trend.latest, 'currency', currency) : 'Not available'}</p>
      {known ? <Sparkline values={trend.values} label={`${name} ${label.toLowerCase()}`} unit="currency" currency={currency} color={color} height={32} className="w-full max-w-40" /> : null}
    </div>
  );
}

function Name({ i, type }: { i: Company; type?: string }) {
  return (
    <div className="min-w-0">
      {/* The link covers the whole row, so there is one stop per company for keyboard and screen reader. */}
      <Link href={href(i)} className="text-lg leading-snug font-semibold break-words text-pen after:absolute after:inset-0">{i.name}</Link>
      <p className="text-sm text-ink-soft">{i.exchange} {i.symbol}{type ? `. ${type}` : ''}</p>
    </div>
  );
}

function Row({ i, type }: { i: Company; type?: string }) {
  const f = i.figures;
  const row = 'relative grid grid-cols-2 gap-x-4 gap-y-3 border-b border-rule py-4 hover:bg-sunken focus-within:bg-sunken';
  if (!f) {
    return (
      <li className={`${row} py-3`}>
        <div className="col-span-2"><Name i={i} type={type} /></div>
        <p className="col-span-2 -mt-2 text-sm text-ink-soft">Figures could not be loaded just now</p>
      </li>
    );
  }
  return (
    <li className={`${row} ${COLUMNS}`}>
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <Name i={i} type={type} />
        <p className="mt-1 text-[13px] text-ink-faint">Year to {formatPeriod(f.periodEnd)}. From {f.source}{f.currency && f.currency !== i.currency ? `, accounts in ${f.currency === 'USD' ? 'US dollars' : 'rupees'}` : ''}.</p>
      </div>
      <TrendCell label="Revenue" name={i.name} trend={f.revenue} currency={f.currency} color={1} />
      <TrendCell label="Net profit" name={i.name} trend={f.netIncome} currency={f.currency} color={2} />
      <div className="col-span-2 lg:col-span-1">
        <p className="text-[13px] text-ink-faint lg:sr-only">Net margin</p>
        {/* The track is 100 of revenue, so one company on its own still reads correctly. */}
        <CompareBar value={f.margin} all={[100]} unit="percent" color={sectorColor(i.sector)} reason={f.marginReason} />
      </div>
    </li>
  );
}

/** A line of the long list: one link holding the name, the symbol and whether there is anything to see. */
function PlainRow({ i, type }: { i: Company; type?: string }) {
  return (
    <li className="border-b border-rule">
      <Link href={href(i)} className="grid min-h-11 items-center gap-x-4 py-2.5 hover:bg-sunken sm:grid-cols-[minmax(0,1fr)_14rem_10rem]">
        <span className="font-semibold break-words text-pen">{i.name}{type ? <span className="block text-sm font-normal text-ink-soft">{type}</span> : null}</span>
        <span className="text-sm text-ink-soft">{i.exchange} {i.symbol}</span>
        <span className="text-sm text-ink-soft">{i.coverage ? 'Figures available' : 'No figures yet'}</span>
      </Link>
    </li>
  );
}

/** Search matches and the full list keep the order they came in. Only a company with figures gets the drawn row. */
export function CompanyList({ rows }: { rows: Company[] }) {
  const types = securityTypes(rows);
  return <ul className="border-t border-rule">{rows.map((i) => (i.figures ? <Row key={i.id} i={i} type={types.get(i.id)} /> : <PlainRow key={i.id} i={i} type={types.get(i.id)} />))}</ul>;
}

/** Companies with figures, as the index of a notebook: one ruled section per sector, one line per company. */
export function CompanyIndex({ rows }: { rows: Company[] }) {
  return (
    <div>
      <p className="mb-4 max-w-prose text-sm text-ink-soft">Net margin is the profit kept from each 100 of revenue. Lines show up to six years; the latest figure is printed above each.</p>
      <div aria-hidden className={`hidden pb-3 text-sm text-ink-soft lg:grid ${COLUMNS}`}>
        <span>Company</span><span>Revenue, by year</span><span>Net profit, by year</span><span>Net margin</span>
      </div>
      {bySector(rows).map(({ sector, rows: mine }, k) => (
        <section key={sector} aria-labelledby={`sector-${k}`} className="mt-6 first-of-type:mt-0">
          <h3 id={`sector-${k}`} className="flex items-baseline gap-2 border-b-2 pb-1 text-xl" style={{ borderColor: colorVar(sectorColor(mine[0]!.sector)) }}>
            {sector}<span className="font-sans text-sm font-normal text-ink-faint">{mine.length === 1 ? '1 company' : `${mine.length} companies`}</span>
          </h3>
          <ul>{mine.map((i) => <Row key={i.id} i={i} />)}</ul>
        </section>
      ))}
    </div>
  );
}
