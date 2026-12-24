import type { MetricDefinition, MetricPoint } from '@/contracts';
import { formatMetric } from '@/lib/format';
import { cn } from '@/lib/utils';
import { AsOf } from './as-of';
import { NotAvailable } from './not-available';

export interface MetricValueProps {
  point: MetricPoint | null | undefined;
  definition: MetricDefinition;
  /** Show the date and source under the value. */
  showAsOf?: boolean;
  className?: string;
}
export function MetricValue({ point, definition, showAsOf, className }: MetricValueProps) {
  if (!point || point.value == null) {
    const reason = point?.reason ?? (point?.status === 'NOT_APPLICABLE' ? `${definition.label} does not apply to this kind of company.` : null);
    return <NotAvailable reason={reason} className={className} />;
  }
  const text = <span className={cn('tabular whitespace-nowrap', className)}>{formatMetric(point, definition.unit)}</span>;
  if (!showAsOf) return text;
  return (
    <span className="inline-flex flex-col">
      {text}
      <AsOf date={point.periodEnd} label="Period to" source={point.provenance?.source} sourceUrl={point.provenance?.sourceUrl} />
    </span>
  );
}
