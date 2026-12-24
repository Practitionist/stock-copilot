import { Badge } from '@/components/ui/badge';
import { formatDateTime } from '@/lib/format';
import type { HealthItem } from '@/server/admin';
import type { Alert } from '@/server/observability';

const STATUS = { ok: ['OK', 'up'], attention: ['Needs attention', 'warn'], not_configured: ['Not configured', 'neutral'] } as const;

export function HealthList({ items }: { items: HealthItem[] }) {
  return (
    <ul>
      {items.map((i) => (
        <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-rule py-2">
          <span className="min-w-0">
            <span className="font-semibold">{i.label}</span>
            <span className="block text-sm break-words text-ink-soft">{i.detail}{i.at ? ` · ${formatDateTime(i.at)}` : ''}</span>
          </span>
          <Badge tone={STATUS[i.status][1]}>{STATUS[i.status][0]}</Badge>
        </li>
      ))}
    </ul>
  );
}

export function AlertList({ alerts }: { alerts: Alert[] }) {
  return (
    <ul>
      {alerts.map((a, i) => (
        <li key={`${a.id}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-rule py-2">
          <span className="min-w-0"><span className="font-semibold">{a.title}</span><span className="block text-sm text-ink-soft">{a.detail}</span></span>
          <Badge tone={a.severity === 'ACTION' ? 'down' : 'warn'}>{a.severity === 'ACTION' ? 'Act now' : 'Watch'}</Badge>
        </li>
      ))}
    </ul>
  );
}
