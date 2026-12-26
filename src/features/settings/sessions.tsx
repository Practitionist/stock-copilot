'use client';
import { focusNext } from '@/components/ui/focus-next';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SkeletonText } from '@/components/ui/skeleton';
import { authClient } from '@/lib/auth-client';
import { formatDateTime } from '@/lib/format';
import { useAction } from './client';
import { ErrorText } from './parts';

/** Sent by a form on the same page that ended sessions, so the list does not go on showing them. */
export const SESSIONS_CHANGED = 'sessions-changed';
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
  const list = useRef<HTMLUListElement>(null);
  /** Which button was pressed: it stays focusable while it works, and the list takes the keyboard once it is gone. */
  const [ending, setEnding] = useState<string | null>(null);
  const end = (which: string, revoke: () => Promise<unknown>) => {
    if (action.pending) return;
    setEnding(which);
    void run(async () => { await revoke(); await load(); focusNext(() => list.current); });
  };
  useEffect(() => {
    const refresh = () => void run(load);
    refresh();
    window.addEventListener(SESSIONS_CHANGED, refresh);
    return () => window.removeEventListener(SESSIONS_CHANGED, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on first show
  }, [load]);

  if (!data) return action.error ? <ErrorText>{action.error}</ErrorText> : <SkeletonText label="Loading your sessions" />;
  const others = data.rows.filter((r) => r.token !== data.current);
  return (
    <>
      <ul ref={list} tabIndex={-1} aria-label="Your sessions">
        {data.rows.map((row) => (
          <li key={row.token} className="flex flex-wrap items-center justify-between gap-2 border-b border-rule py-3">
            <span>
              <span className="font-semibold">{describeDevice(row.userAgent)}</span>
              <span className="block text-sm text-ink-soft">Signed in {formatDateTime(row.createdAt)}</span>
            </span>
            {row.token === data.current ? <Badge tone="pen">This device</Badge> : (
              <Button variant="secondary" size="sm" pending={action.pending && ending === row.token} onClick={() => end(row.token, () => authClient.revokeSession({ token: row.token }))}>Sign out</Button>
            )}
          </li>
        ))}
      </ul>
      <ErrorText>{action.error}</ErrorText>
      {others.length > 0 ? <div><Button variant="secondary" pending={action.pending && ending === 'all'} onClick={() => end('all', () => authClient.revokeOtherSessions())}>Sign out everywhere else</Button></div> : null}
    </>
  );
}
