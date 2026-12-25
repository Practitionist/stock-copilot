import { AsOf } from '@/components/data/as-of';
import type { OwnFigures } from '@/server/samples';

/** What the database holds now, to compare an answer with. */
export function Figures({ figures }: { figures: OwnFigures }) {
  return (
    <div className="flex max-w-2xl flex-col gap-1 border-l-2 border-rule-strong pl-3">
      <p className="font-semibold">Our own figures for {figures.company.name}</p>
      <dl className="text-sm">
        {figures.lines.map((l) => (
          <div key={l.label} className="py-1">
            <dt className="inline font-semibold">{l.label}: </dt>
            <dd className="tabular inline">{l.values.length ? l.values.map((v) => `${v.value} (${v.period})`).join(', ') : 'not in our records'}</dd>
          </div>
        ))}
      </dl>
      {figures.sources.map((s) => <AsOf key={`${s.source} ${s.sourceUrl}`} date={s.asOf} source={s.source} sourceUrl={s.sourceUrl} />)}
      <p className="text-sm text-ink-soft">Read from our records just now. They are not saved with the question.</p>
    </div>
  );
}
