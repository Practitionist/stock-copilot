'use client';
import { useState } from 'react';
import { useHydrated } from '@/components/shell/use-hydrated';
import { Button } from '@/components/ui/button';
import { authClient } from '@/lib/auth-client';
import { authErrorText } from './form-parts';

export function GoogleButton({ callbackURL }: { callbackURL: string }) {
  const hydrated = useHydrated();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <Button variant="secondary" disabled={!hydrated} onClick={async () => {
        const result = await authClient.signIn.social({ provider: 'google', callbackURL });
        if (result.error) setError(authErrorText(result.error));
      }}>Continue with Google</Button>
      <p role="alert" className="text-sm text-down empty:hidden">{error}</p>
      <p className="flex items-center gap-3 text-sm text-ink-faint before:h-px before:flex-1 before:bg-rule after:h-px after:flex-1 after:bg-rule">or use email</p>
    </div>
  );
}
