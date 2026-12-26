'use client';
import { focusNext } from '@/components/ui/focus-next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { errorText, request } from '@/features/copilot/http';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { NotificationView } from './queries';

const markRead = (id: string | null) => request(id ? `/api/notifications/${encodeURIComponent(id)}` : '/api/notifications', { method: 'PATCH', keepalive: true });

export function InboxList({ items, unread, charts }: { items: NotificationView[]; unread: number; /** Drawn by the server, by message id. */ charts?: Record<string, ReactNode> }) {
  const router = useRouter();
  const toast = useToast();
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState(false);
  const isRead = (n: NotificationView) => n.read || read.has(n.id);
  const one = async (id: string) => {
    setRead((s) => new Set(s).add(id));
    try { await markRead(id); router.refresh(); } catch (e) {
      setRead((s) => { const next = new Set(s); next.delete(id); return next; });
      toast({ title: 'Not marked as read', description: errorText(e), tone: 'error' });
    }
  };
  const all = async () => {
    setPending(true);
    try { await markRead(null); setRead(new Set(items.map((i) => i.id))); focusNext(() => document.getElementById('unread-count')); router.refresh(); } catch (e) { toast({ title: 'Not marked as read', description: errorText(e), tone: 'error' }); } finally { setPending(false); }
  };
  return (
    <>
      <div className="flex min-h-11 items-center justify-between gap-3">
        <p id="unread-count" role="status" className="text-sm text-ink-soft">{unread === 0 ? 'Everything is read.' : `${unread} unread`}</p>
        {unread > 0 ? <Button variant="quiet" size="sm" pending={pending} onClick={() => void all()}>Mark all as read</Button> : null}
      </div>
      <ul className="divide-y divide-rule border-y border-rule">
        {items.map((n) => (
          <li key={n.id} className="py-3">
            <div className="flex items-start gap-2">
            <Link href={n.href} onClick={() => { if (!isRead(n)) void markRead(n.id).then(() => router.refresh()).catch(() => undefined); }} className="group min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {isRead(n) ? null : <Badge tone="pen">Unread</Badge>}
                <span className={cn('min-w-0 break-words group-hover:underline', !isRead(n) && 'font-semibold')}>{n.title}</span>
              </span>
              {n.body ? <span className="mt-0.5 block break-words text-ink-soft">{n.body}</span> : null}
              <time dateTime={n.createdAt} className="mt-0.5 block text-[13px] text-ink-faint">{formatDateTime(n.createdAt)}</time>
            </Link>
            {isRead(n) ? null : <Button variant="quiet" size="sm" onClick={() => void one(n.id)} aria-label={`Mark read: ${n.title}`}>Mark read</Button>}
            </div>
            {charts?.[n.id] ? <div className="mt-3 max-w-xl">{charts[n.id]}</div> : null}
          </li>
        ))}
      </ul>
    </>
  );
}
