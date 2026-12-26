'use client';
import { useEffect } from 'react';
import type { State } from '@/server/whats-new/state';

/** Tells the server what is on screen, so that the next visit starts after it. Without it nothing is lost: the same news is shown again. */
export function Seen({ companies }: { companies: readonly { id: string; state: State }[] }) {
  const shown = JSON.stringify({ companies });
  useEffect(() => { void fetch('/api/whats-new/seen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: shown }).catch(() => undefined); }, [shown]);
  return null;
}
