import { NotAvailable } from '@/components/data/not-available';
import { METRIC_BY_KEY, type EntityKind } from '@/contracts';

export const applies = (key: string, kind: EntityKind): boolean => (METRIC_BY_KEY.get(key)?.appliesTo as readonly EntityKind[] | undefined)?.includes(kind) ?? false;
/** A measure that does not describe this kind of company is a different thing from a figure we do not have. */
export function Gap({ metricKey, kind, reason }: { metricKey: string; kind: EntityKind; reason?: string | null }) {
  if (!applies(metricKey, kind)) return <span className="text-[13px] text-ink-faint">Not applicable</span>;
  return <NotAvailable reason={reason ?? 'Not in the filings we hold.'} />;
}
export const gapText = (key: string, kind: EntityKind): string | null => (applies(key, kind) ? null : 'Not applicable');
