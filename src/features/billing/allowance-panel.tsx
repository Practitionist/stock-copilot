import { Badge } from '@/components/ui/badge';
import type { AllowanceView } from '@/contracts';
import { formatDate, formatNumber } from '@/lib/format';

function Meter({ label, remaining, total }: { label: string; remaining: number; total: number }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-rule py-3">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="tabular text-right"><span className="text-xl font-semibold">{formatNumber(remaining, 0)}</span> left of {formatNumber(total, 0)}</dd>
    </div>
  );
}

export function AllowancePanel({ allowance, planName }: { allowance: AllowanceView; planName: string }) {
  return (
    <div>
      <p className="flex flex-wrap items-center gap-2 text-lg">
        <span>You are on <strong>{planName}</strong></span>
        {allowance.status === 'PAST_DUE' ? <Badge tone="warn">Renewal payment is overdue</Badge> : null}
        {allowance.cancelAtPeriodEnd ? <Badge tone="warn">Will not renew</Badge> : null}
      </p>
      <dl className="mt-2">
        <Meter label="Quick answers" {...allowance.quick} />
        <Meter label="Full reports" {...allowance.deep} />
        <Meter label="Theses you can still add" remaining={Math.max(0, allowance.theses.limit - allowance.theses.used)} total={allowance.theses.limit} />
      </dl>
      <p className="mt-2 text-sm text-ink-soft">
        {allowance.resetsAt ? <>Your plan allowance resets on <time dateTime={allowance.resetsAt}>{formatDate(allowance.resetsAt)}</time>. Unused plan allowance does not carry over.</> : 'Your allowance has no reset date yet.'}
      </p>
    </div>
  );
}
