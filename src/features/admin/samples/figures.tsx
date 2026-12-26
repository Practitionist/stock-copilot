import { externalUrl } from '@/components/data/safe-url';
import { textLink } from '@/components/ui/styles';
import { sourceLabel } from '@/lib/source-label';
import type { OwnFigures } from '@/server/samples';

/** What the database holds now, to compare an answer with. Each figure stands beside its own year and its own source. */
export function Figures({ figures }: { figures: OwnFigures }) {
  return (
    <div className="flex max-w-2xl flex-col gap-2 border-l-2 border-rule-strong pl-3">
      <p className="font-semibold">Our own figures for {figures.company.name}</p>
      {figures.lines.map((l) => (
        <div key={l.label}>
          <p className="text-sm"><strong>{l.label}</strong> <span className="text-ink-soft">({l.plain.charAt(0).toLowerCase() + l.plain.slice(1)})</span></p>
          {l.values.length ? (
            <ul className="text-sm">
              {l.values.map((v) => { const url = externalUrl(v.sourceUrl), from = sourceLabel(v.source); return (
                <li key={v.period} className="flex flex-wrap items-baseline gap-x-2 border-b border-rule py-1.5">
                  <span className="tabular font-semibold">{v.value}</span><span>{v.period}</span>
                  {from ? <span className="text-[13px] text-ink-soft">{url ? <a href={url} target="_blank" rel="noreferrer" className={textLink}>{from}<span className="sr-only">: {l.label}, {v.period}</span></a> : from}</span> : null}
                </li>
              ); })}
            </ul>
          ) : <p className="text-sm">Not in our records.</p>}
        </div>
      ))}
      <p className="text-sm text-ink-soft">Read from our records just now. They are not saved with the question.</p>
    </div>
  );
}
