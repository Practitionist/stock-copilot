import type { CurrencyCode, UnitKind } from '@/lib/format';
import { cn } from '@/lib/utils';
import { amount } from './amount';
import { isNum, real } from './geometry/scale';
import type { Series } from './types';

/**
 * Companies in order for one measure and one period, one bar each on a shared scale from zero. The one the reader asked
 * about has the strong colour, a heavier name and a word for screen readers. Every figure is printed, so there is nothing to point at.
 */
export function RankBars({ label, series, focusId, unit, currency = 'INR', say = (v) => amount(v, unit, currency), most = 0 }: { label: string; series: readonly Series[]; focusId: string | null; unit: UnitKind; currency?: CurrencyCode; /** How a figure is printed, when it is not the unit alone. */ say?: (v: number) => string; /** The longest bar of a list this one stands beside, so that both have one scale. */ most?: number }) {
  const known = real(series.map((s) => s.values[0])), low = Math.min(0, ...known), span = Math.max(0, most, ...known) - low || 1;
  const at = (v: number) => ((v - low) / span) * 100;
  return (
    <ol aria-label={label} className="viz grid grid-cols-[minmax(0,auto)_minmax(4rem,1fr)_auto] items-center gap-x-3 gap-y-3 text-sm">
      {series.map((s) => {
        const v = s.values[0], mine = s.id === focusId;
        if (!isNum(v)) return null;
        return (
          <li key={s.id} className="col-span-3 grid grid-cols-subgrid items-center">
            <span className={cn('min-w-0 leading-tight', mine ? 'font-semibold' : 'text-ink-soft')}>{s.name}{mine ? <span className="sr-only"> (the one you asked about)</span> : null}</span>
            <span aria-hidden className="relative block h-6">
              <span className="viz-grow-x absolute inset-y-0 rounded-[2px]" style={{ left: `${Math.min(at(0), at(v))}%`, width: `max(1px, ${Math.abs(at(v) - at(0))}%)`, background: mine || !focusId ? 'var(--viz-1)' : 'var(--viz-mute)' }} />
              {low < 0 ? <span className="absolute -inset-y-0.5 w-px bg-ink-soft" style={{ left: `${at(0)}%` }} /> : null}
            </span>
            <span className={cn('tabular text-right whitespace-nowrap', mine && 'font-semibold')}>{say(v)}</span>
          </li>
        );
      })}
    </ol>
  );
}
