import Link from 'next/link';
import { externalUrl } from '@/components/data/safe-url';
import { textLink } from '@/components/ui/styles';
import { METRIC_BY_KEY } from '@/contracts';
import { formatByUnit } from '@/lib/format';
import type { Example, Spec, Tone } from './examples';
import { FORMULAS } from './formulas';

/** The same colour for the same thing as on company pages. */
const FILL: Record<Tone, string> = { revenue: 'bg-viz-1', profit: 'bg-viz-2', cash: 'bg-viz-3', subject: 'bg-viz-4', other: 'bg-viz-mute' };

/** Bars to one scale, each with its amount printed, so the picture never has to be read by size or colour alone. */
function Picture({ example }: { example: Example }) {
  const max = Math.max(...example.bars.map((b) => b.value));
  return (
    <ul className="space-y-2">
      {example.bars.map((b) => (
        <li key={b.label}>
          <p className="flex justify-between gap-3 text-sm"><span className="text-ink-soft">{b.label}</span><span className="tabular whitespace-nowrap">{formatByUnit(b.value, 'currency', example.currency)}</span></p>
          <span aria-hidden className="mt-0.5 block h-3 rounded-[2px] bg-sunken"><span className={`viz-grow-x block h-full rounded-[2px] ${FILL[b.tone]}`} style={{ width: `max(3px, ${(b.value / max) * 100}%)` }} /></span>
        </li>
      ))}
    </ul>
  );
}

/** One formula: the question and what it means on the left, the worked picture on the right. */
export function Worked({ spec, example }: { spec: Spec; example: Example | null }) {
  const metric = METRIC_BY_KEY.get(spec.key)!;
  const url = externalUrl(example?.sourceUrl);
  return (
    <article id={`example-${spec.key}`} className="grid gap-x-10 gap-y-4 border-t border-rule py-6 md:grid-cols-2">
      <div>
        <h3 className="text-xl">{spec.question}</h3>
        <p className="mt-1 font-semibold">{metric.label}</p>
        <p className="text-ink-soft">{spec.tells}</p>
        <details className="mt-1">
          <summary className="flex min-h-11 cursor-pointer items-center text-pen sm:min-h-9">What it cannot tell you</summary>
          <p className="max-w-prose pb-2 text-ink-soft">{spec.misses}</p>
        </details>
      </div>
      {example ? (
        <div className="min-w-0">
          <p className="mb-2 text-sm text-ink-faint">
            <Link href={example.company.href} className={textLink}>{example.company.name}</Link>, year to {example.period}{example.currency === 'USD' && example.company.href.startsWith('/companies/NSE/') ? ', reported in US dollars' : ''}
          </p>
          <Picture example={example} />
          <p className="mt-3 border-t border-rule-strong pt-2">
            <span className="tabular block text-sm break-words text-ink-soft">{example.sum} =</span>
            <span className="tabular text-3xl font-semibold">{example.result}</span>
          </p>
          <p className="mt-1 text-[13px] text-ink-faint">
            Source: {url ? <a href={url} rel="noreferrer" target="_blank" className="underline underline-offset-4">{example.source === 'sec-edgar:companyfacts' ? 'US company filings (SEC)' : example.source}</a> : example.source}. Amounts are shown rounded.
          </p>
        </div>
      ) : (
        <p className="self-center border-y border-dashed border-rule-strong py-6 text-sm text-ink-soft">No worked example just now: we hold no company with every figure this needs. The formula is: {FORMULAS[spec.key]}</p>
      )}
    </article>
  );
}
