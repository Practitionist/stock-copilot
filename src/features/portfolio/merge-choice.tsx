import { RadioGroup } from '@/components/ui/radio-group';
import { formatMoney, formatNumber } from '@/lib/format';
import { together, type Lot, type MergeMode } from '@/server/portfolio/merge';

export const lotText = (lot: Lot, currency: 'INR' | 'USD') => `${formatNumber(lot.quantity, 4)} at ${formatMoney(lot.avgCost, currency, { digits: 2 })}`;

/** Shown when a holding is added by hand for a company the portfolio already has. */
export function MergeChoice({ held, lot, currency, name, mode, onMode }: { held: Lot; lot: Lot; currency: 'INR' | 'USD'; name: string; mode: MergeMode | null; onMode: (mode: MergeMode) => void }) {
  return (
    <div role="status" className="border-l-2 border-warn pl-3">
      <p className="font-semibold">You already hold {name}: {lotText(held, currency)}</p>
      <RadioGroup name="merge" legend="What should happen?" value={mode ?? ''} onValueChange={(v) => onMode(v === 'replace' ? 'replace' : 'add')} className="mt-2"
        options={[
          { value: 'add', label: 'Add together', description: `Becomes ${lotText(together(held, lot), currency)}, the average of both.` },
          { value: 'replace', label: 'Replace', description: `Becomes ${lotText(lot, currency)}. What was there is dropped.` },
        ]} />
      <p className="text-sm text-ink-soft">Then press Save.</p>
    </div>
  );
}
