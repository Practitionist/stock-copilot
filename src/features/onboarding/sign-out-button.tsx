'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { authClient } from '@/lib/auth-client';

export function SignOutButton() {
  const [pending, setPending] = useState(false);
  return (
    <Button variant="quiet" size="sm" pending={pending} onClick={async () => {
      setPending(true);
      const { error } = await authClient.signOut();
      if (error) setPending(false);
      else window.location.assign('/');
    }}>Sign out</Button>
  );
}
