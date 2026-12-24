'use client';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import { authClient } from '@/lib/auth-client';
import { formatDateTime } from '@/lib/format';
import { useAction } from './client';
import { ErrorText } from './parts';

interface Row { token: string; userAgent?: string | null; createdAt: Date | string }

/** "Chrome on Windows". The raw header is long and tells a person nothing. */
export function describeDevice(agent: string | null | undefined): string {
  if (!agent) return 'Unknown device';
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /(Chrome|CriOS)\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'A browser';
  const system = /iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac OS X/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : null;
  return system ? `${browser} on ${system}` : browser;
}

export function Sessions() {
  const [data, setData] = useState<{ rows: Row[]; current: string | null } | null>(null);
  const action = useAction();
  const load = useCallback(async () => {
    const [list, current] = await Promise.all([authClient.listSessions(), authClient.getSession()]);
    if (list.error) throw new Error('We could not list your sessions.');
    setData({ rows: list.data ?? [], current: current.data?.session.token ?? null });
  }, []);
  const { run } = action;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on first show
  useEffect(() => { void run(load); }, [load]);

  if (!data) return action.error ? <ErrorText>{action.error}</ErrorText> : <SkeletonText label="Loading your sessions" />;
  const others = data.rows.filter((r) => r.token !== data.current);
  return (
    <>
      <ul>
        {data.rows.map((row) => (
          <li key={row.token} className="flex flex-wrap items-center justify-between gap-2 border-b border-rule py-3">
            <span>
              <span className="font-semibold">{describeDevice(row.userAgent)}</span>
              <span className="block text-sm text-ink-soft">Signed in {formatDateTime(row.createdAt)}</span>
            </span>
            {row.token === data.current ? <Badge tone="pen">This device</Badge> : (
              <Button variant="secondary" size="sm" disabled={action.pending} onClick={() => void run(async () => { await authClient.revokeSession({ token: row.token }); await load(); })}>Sign out</Button>
            )}
          </li>
        ))}
      </ul>
      <ErrorText>{action.error}</ErrorText>
      {others.length > 0 ? <div><Button variant="secondary" pending={action.pending} onClick={() => void run(async () => { await authClient.revokeOtherSessions(); await load(); })}>Sign out everywhere else</Button></div> : null}
    </>
  );
}
