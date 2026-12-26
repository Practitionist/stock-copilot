import { AsOf } from '@/components/data/as-of';
import { Tabs } from '@/components/ui/tabs';
import type { CompanyView, StatementLines } from '@/contracts';
import { formatNumber, formatPeriod } from '@/lib/format';
import { cn } from '@/lib/utils';
import { gapNotes, GENERAL_STATEMENTS, isWorkedOut, LENDER_STATEMENTS, rowsFor, rowValue, type Statement } from './statement-rows';

const UNIT = { INR: { size: 1e7, name: '₹ crore' }, USD: { size: 1e6, name: '$ million' } } as const;

/** One statement as a table. Also a block on a board. */
export function StatementTable({ s, lines, name }: { s: Statement; lines: readonly StatementLines[]; name: string }) {
  const newest = lines[0];
  if (!newest) return null;
  const unit = UNIT[newest.currency === 'USD' ? 'USD' : 'INR'], currency = newest.currency === 'USD' ? 'USD' as const : 'INR' as const;
  const yearly = newest.periodType === 'ANNUAL';
  const span = s.id === 'balance' ? 'At the end of each period' : yearly ? 'Full years' : 'Single quarters';
  const caption = `${name}, ${s.title.toLowerCase()}, ${yearly ? 'yearly' : 'quarterly'}`;
  const rows = rowsFor(s, lines);
  const redefined = rows.flatMap((row) => lines.slice(0, -1).filter((l) => (l.breaks as readonly string[]).includes(row.key)).map((l) => `${row.label} before ${formatPeriod(l.periodEnd)}`));
  const starred = lines.some((l) => rows.some((row) => rowValue(l, row.key) !== null && isWorkedOut(l, row.key)));
  return (
    <div>
      <p className="mb-2 text-sm text-ink-soft">{span}, {unit.name}.</p>
      <div role="region" aria-label={caption} tabIndex={0} className="max-w-full overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{caption}, {unit.name}</caption>
          <thead><tr><th scope="col" className="sticky-col sticky left-0 z-10 border-b border-rule-strong bg-paper py-2 pr-3 text-left font-semibold text-ink-soft">Line</th>{lines.map((l) => <th key={l.periodEnd} scope="col" className="border-b border-rule-strong py-2 pl-5 text-right font-semibold whitespace-nowrap text-ink-soft">{formatPeriod(l.periodEnd)}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" className={cn('sticky-col sticky left-0 z-10 max-w-44 min-w-36 border-b border-rule bg-paper py-2 pr-3 text-left sm:max-w-none', row.total ? 'font-semibold' : 'font-normal')}>{row.label}</th>
                {lines.map((l) => {
                  const v = l.currency === newest.currency ? rowValue(l, row.key) : null;
                  return <td key={l.periodEnd} className={cn('tabular border-b border-rule py-2 pl-5 text-right whitespace-nowrap', row.total && 'font-semibold', v === null && 'font-normal text-ink-faint')}>{v === null ? 'Not reported' : <>{formatNumber(v / unit.size, 0, currency)}{isWorkedOut(l, row.key) ? '*' : ''}</>}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 max-w-prose space-y-1 text-[13px] text-ink-faint">
        <p><AsOf date={newest.periodEnd} label="Newest period to" source={newest.provenance.source} sourceUrl={newest.provenance.sourceUrl} />. “Not reported” means the data we read does not have the line, even if the printed report does.</p>
        {starred ? <p>* We worked this out from the reported lines beside it.</p> : null}
        {gapNotes(s, lines).map((n) => <p key={n}>{n}</p>)}
        {redefined.length ? <p>Defined differently: {redefined.join('; ')}.</p> : null}
        {s.id === 'cash' ? <p>We do not hold the investing and financing totals yet.</p> : null}
      </div>
    </div>
  );
}
/** The accounts as filed, newest period first. */
export function Statements({ company, name, annual, quarterly }: { company: CompanyView; name: string; annual: readonly StatementLines[]; quarterly: readonly StatementLines[] }) {
  const lender = company.instrument.entityType === 'BANK' || company.instrument.entityType === 'NBFC';
  const tables = (lines: readonly StatementLines[]) => <Tabs label="Statement" tabs={(lender ? LENDER_STATEMENTS : GENERAL_STATEMENTS).map((s) => ({ value: s.id, label: s.title, content: <StatementTable s={s} lines={lines} name={name} /> }))} />;
  if (quarterly.length === 0) return tables(annual);
  return <Tabs label="Period of the statements" tabs={[{ value: 'ANNUAL', label: 'Yearly', content: tables(annual) }, { value: 'QUARTER', label: 'Quarterly', content: tables(quarterly.slice(0, 9)) }]} />;
}
