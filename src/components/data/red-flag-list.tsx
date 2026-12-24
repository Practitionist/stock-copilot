import { METRIC_BY_KEY, type RedFlag } from '@/contracts';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { formatPeriod } from '@/lib/format';
import { cn } from '@/lib/utils';

const SEVERITY: Record<RedFlag['severity'], { word: string; tone: BadgeTone }> = {
  SERIOUS: { word: 'Serious', tone: 'down' }, WATCH: { word: 'Watch', tone: 'warn' }, INFO: { word: 'Note', tone: 'neutral' },
};
const ORDER = { SERIOUS: 0, WATCH: 1, INFO: 2 } as const;

export function RedFlagList({ flags, emptyText = 'None of our checks raised a flag on the figures we have. That is not a clean bill of health.', className }: { flags: readonly RedFlag[]; emptyText?: string; className?: string }) {
  if (flags.length === 0) return <p className={cn('text-ink-soft', className)}>{emptyText}</p>;
  return (
    <ul className={cn('divide-y divide-rule border-y border-rule', className)}>
      {[...flags].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]).map((flag) => (
        <li key={flag.id} className="py-3">
          <p className="flex flex-wrap items-center gap-2">
            <Badge tone={SEVERITY[flag.severity].tone}>{SEVERITY[flag.severity].word}</Badge>
            <span className="font-semibold">{flag.title}</span>
          </p>
          <p className="mt-1 text-ink-soft">{flag.explanation}</p>
          <p className="mt-1 text-[13px] text-ink-faint">
            Period ending {formatPeriod(flag.periodEnd)}
            {flag.metricKeys.length > 0 ? ` · Based on ${flag.metricKeys.map((k) => METRIC_BY_KEY.get(k)?.label ?? k).join(', ')}` : null}
          </p>
        </li>
      ))}
    </ul>
  );
}
