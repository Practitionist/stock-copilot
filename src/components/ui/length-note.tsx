import { formatNumber } from '@/lib/format';
import { plural } from '@/lib/plural';

/** Nothing is ever cut off while typing. Near the limit this counts; past it, it says how much to take out. */
export function LengthNote({ length, max, then, id }: { length: number; max: number; /** What shortening it allows: "to send it". */ then: string; id?: string }) {
  const over = length - max;
  return (
    <p id={id} role="status" className={over > 0 ? 'text-sm font-semibold text-down' : 'text-sm text-ink-soft empty:hidden'}>
      {over > 0 ? `This is ${plural(over, 'character')} too long. The limit is ${formatNumber(max, 0)}. Shorten it ${then}.` : length >= max * 0.9 ? `${formatNumber(length, 0)} of ${formatNumber(max, 0)} characters` : ''}
    </p>
  );
}
