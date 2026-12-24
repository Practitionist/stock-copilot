import { ChartFrame } from '@/components/charts/chart-frame';
import { CompareBar } from '@/components/charts/compare-bar';
import { gridTable } from '@/components/charts/tables';
import { colorVar } from '@/components/charts/types';
import type { Company } from './queries';
import { bySector, sectorColor } from './view';

interface Measure { key: 'margin' | 'growth'; title: string; subtitle: string; column: string; note: string }
const MEASURES: Measure[] = [
  { key: 'margin', title: 'How much of each sale is kept as profit?', subtitle: 'Net margin in each company’s latest year', column: 'Net margin', note: 'A bank’s revenue includes the interest it earns, so compare banks only with each other.' },
  { key: 'growth', title: 'Whose sales grew in the latest year?', subtitle: 'Revenue compared with the year before', column: 'Revenue growth', note: 'The latest years do not all end on the same date. The list above says which year each one is.' },
];

/** Percentages only, because amounts in rupees and dollars cannot be ranked against each other. */
export function SectorView({ rows }: { rows: Company[] }) {
  const companies = rows.filter((r) => r.figures);
  if (companies.length < 2) return null;
  const groups = bySector(companies);
  return (
    <section aria-labelledby="by-sector" className="mt-14">
      <h2 id="by-sector" className="text-2xl">Sector by sector</h2>
      <ul className="mt-2 mb-6 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">
        {groups.map((g) => <li key={g.sector} className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: colorVar(sectorColor(g.rows[0]!.sector)) }} />{g.sector}</li>)}
      </ul>
      <div className="grid gap-x-10 gap-y-10 md:grid-cols-2">
        {MEASURES.map((m) => {
          const all = companies.map((c) => c.figures![m.key]);
          const reason = (c: Company) => (m.key === 'margin' ? c.figures!.marginReason : c.figures!.growthReason);
          const table = gridTable(m.column, 'Company', [m.column], groups.flatMap((g) => g.rows.map((c) => ({ label: c.name, values: [c.figures![m.key]], reasons: [reason(c)] }))), 'percent');
          return (
            <ChartFrame key={m.key} title={m.title} subtitle={m.subtitle} table={table} source={{ name: null }} note={m.note}>
              {groups.map((g) => (
                <ul key={g.sector} aria-label={g.sector} className="border-b border-rule py-1.5 last:border-b-0">
                  {g.rows.map((c) => (
                    <li key={c.id} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] items-center gap-3 py-1 text-sm">
                      <span className="truncate" title={c.name}>{c.name}</span>
                      <CompareBar value={c.figures![m.key]} all={all} unit="percent" color={sectorColor(c.sector)} reason={reason(c)} />
                    </li>
                  ))}
                </ul>
              ))}
            </ChartFrame>
          );
        })}
      </div>
    </section>
  );
}
