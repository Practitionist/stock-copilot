'use client';
import { Check, Eye } from 'lucide-react';
import { useState } from 'react';
import { Button, LinkButton } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { followCompanyAction } from '@/features/watchlists/actions';

export function WatchButton({ instrumentId, watching, signInHref }: { instrumentId: string; watching: boolean; /** Set when signed out. */ signInHref: string | null }) {
  const [on, setOn] = useState(watching);
  const [pending, setPending] = useState(false);
  const toast = useToast();
  if (signInHref) return <LinkButton href={signInHref} variant="secondary"><Eye aria-hidden className="size-4" />Watch</LinkButton>;
  if (on) return <LinkButton href="/watchlists" variant="secondary"><Check aria-hidden className="size-4" />Watching</LinkButton>;
  return (
    <Button variant="secondary" pending={pending} onClick={async () => {
      setPending(true);
      const result = await followCompanyAction(instrumentId).catch(() => ({ ok: false, error: 'We could not reach the site. Check your connection and try again.' }) as const);
      setPending(false);
      if (!result.ok) return void toast({ title: 'Not added', description: result.error, tone: 'error' });
      setOn(true);
      toast({ title: `Added to ${result.data.watchlist}`, description: 'You will see new filings and results in your inbox.' });
    }}>{pending ? null : <Eye aria-hidden className="size-4" />}Watch</Button>
  );
}
