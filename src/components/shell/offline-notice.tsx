'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';

const subscribe = (changed: () => void) => { window.addEventListener('online', changed); window.addEventListener('offline', changed); return () => { window.removeEventListener('online', changed); window.removeEventListener('offline', changed); }; };

/** Says when the connection is gone, and keeps a click on a link from ending on the browser's error page. */
export function OfflineNotice() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const [wanted, setWanted] = useState<string | null>(null);
  const router = useRouter();
  useEffect(() => {
    if (online) return;
    const stop = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.('a');
      if (!link || link.origin !== location.origin || link.target === '_blank' || link.getAttribute('href')?.startsWith('#')) return;
      e.preventDefault();
      e.stopPropagation();
      setWanted(link.pathname + link.search);
    };
    document.addEventListener('click', stop, true);
    return () => document.removeEventListener('click', stop, true);
  }, [online]);
  const open = () => { const to = wanted; setWanted(null); if (to) router.push(to); };
  return (
    <div role="status" className="empty:hidden">
      {!online ? <p className="border-b border-warn bg-sunken px-4 py-2 text-sm">You are offline. {wanted ? 'That page needs a connection. We will offer it again when you are back.' : 'You can keep reading this page. Nothing new can be loaded or saved until you are back.'}</p>
        : wanted ? <div className="flex flex-wrap items-center gap-3 border-b border-rule bg-sunken px-4 py-2 text-sm"><p>You are back online.</p><Button size="sm" variant="secondary" onClick={open}>Open the page you chose</Button><Button size="sm" variant="quiet" onClick={() => setWanted(null)}>Stay here</Button></div> : null}
    </div>
  );
}
