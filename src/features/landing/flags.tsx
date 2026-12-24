import Link from 'next/link';
import { textLink } from '@/components/ui/styles';
import { shortName } from '@/features/company/name';
import { CheckRows } from '@/features/company/red-flags';
import type { StoryCompany } from './data';

/** Two made-up lines that part ways. No axis, no numbers and no company, so it cannot be read as anyone's accounts. */
function PatternDrawing() {
  return (
    <figure>
      <svg role="img" aria-label="An illustration without a company. Two lines rise together, then the line for unsold stock climbs away from the line for sales." viewBox="0 0 480 220" className="w-full">
        <path d="M250 112 L330 78 L410 44 L460 20 L460 82 L410 92 L330 102 Z" fill="var(--viz-2)" opacity="0.14" />
        <line x1="10" x2="470" y1="200" y2="200" stroke="var(--viz-axis)" />
        <path d="M20 160 L95 148 L170 132 L250 114 L330 102 L410 92 L460 82" fill="none" stroke="var(--viz-1)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M20 176 L95 160 L170 142 L250 112 L330 78 L410 44 L460 20" fill="none" stroke="var(--viz-2)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        <g className="font-semibold" fontSize="16" fill="var(--ink)"><text x="372" y="122">Sales</text><text x="296" y="56" textAnchor="end">Unsold stock</text></g>
      </svg>
      <figcaption className="mt-1 text-sm font-semibold text-pen">An illustration, not a company&rsquo;s figures</figcaption>
    </figure>
  );
}

/** How one check works, on a drawing. A real company appears only when none of its checks raised a flag. */
export function Flags({ stories }: { stories: readonly StoryCompany[] }) {
  const calm = stories.find((s) => s.instrument.id === 'NSE:DRREDDY' && s.calmChecks) ?? stories.find((s) => s.calmChecks);
  return (
    <section aria-labelledby="flags">
      <h2 id="flags" className="max-w-3xl text-4xl sm:text-5xl">Patterns worth a second look, with the ordinary reasons beside them</h2>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center">
        <PatternDrawing />
        <div>
          <h3 className="text-2xl">Stock growing faster than sales</h3>
          <p className="mt-2 text-lg">Goods sit longer before they are sold. That ties up cash, and some may have to be sold for less.</p>
          <h4 className="mt-5 font-sans text-base font-semibold">Ordinary reasons for it</h4>
          <ul className="mt-1 divide-y divide-rule border-y border-rule text-ink-soft">{['Stocking up before a launch or a festival season', 'A new plant, or new shops to fill', 'Buying raw material before its price rises'].map((r) => <li key={r} className="py-2">{r}</li>)}</ul>
          <p className="mt-4 text-ink-soft">So a flag is a question to ask, never an accusation.</p>
        </div>
      </div>
      {calm ? (
        <div className="mt-12">
          <h3 className="mb-4 text-2xl">The same checks on {shortName(calm.instrument)}: none raised a flag</h3>
          <CheckRows checks={calm.calmChecks!} />
          <p className="mt-3 text-sm text-ink-soft">Real figures, from its filings. No flag means these patterns are absent, not that nothing can go wrong. <Link href={`/companies/${calm.instrument.exchange}/${calm.instrument.symbol}#flags`} className={textLink}>See the checks on its page</Link></p>
        </div>
      ) : null}
    </section>
  );
}
