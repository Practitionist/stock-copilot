'use client';
import { PASSWORD_COMMON } from '@/server/auth/rules';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/shell/use-hydrated';

export interface AuthError { code?: string; message?: string; status?: number }

/** Plain words for the failures people actually hit. Server messages are used where they are already clear. */
export function authErrorText(error: AuthError): string {
  switch (error.code) {
    case 'INVALID_EMAIL_OR_PASSWORD': return 'That email and password do not match. Check both and try again.';
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL': return 'An account with this email already exists. Sign in instead.';
    case 'PASSWORD_COMMON': return PASSWORD_COMMON;
    case 'PASSWORD_TOO_SHORT': return 'Use at least 10 characters for your password.';
    case 'PASSWORD_TOO_LONG': return 'Use 128 characters or fewer for your password.';
    case 'EMAIL_NOT_VERIFIED': return 'Confirm your email first. Use the link we sent you.';
    case 'INVALID_TOKEN': return 'This reset link has expired or was already used. Ask for a new one.';
    case 'INVALID_CODE':
    case 'INVALID_TWO_FACTOR_AUTHENTICATION': return 'That code is not correct. Codes change every 30 seconds, so try the current one.';
    case 'INVALID_BACKUP_CODE': return 'That backup code is not valid. Each one works only once.';
    case 'INVALID_PASSWORD': return 'That password is not correct.';
    default:
      // Our limits (RATE_LIMITED) say how long in their message. Of any other we do not know, so we do not promise.
      if (error.status === 429 && error.code !== 'RATE_LIMITED') return 'Too many attempts. Wait a few minutes and try again.';
      if ((error.status ?? 0) >= 500) return 'Something is wrong on our side, not with your details. Please try again in a few minutes.';
      return error.message || 'That did not work. Please try again.';
  }
}

const LEAVING = Symbol('leaving');
/**
 * Opens a page after the person's sign-in has changed. A full load, because the pages kept in memory were made for
 * someone signed out. The address replaces this one, so Back does not return to a form that is done with.
 */
export function leaveFor(path: string): typeof LEAVING {
  window.location.replace(path);
  return LEAVING;
}

/** Runs a submit handler once at a time and keeps the message to show. While the next page loads the button stays busy. */
export function useAuthSubmit(run: (data: FormData) => Promise<string | null | typeof LEAVING>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const result = await run(data);
      if (result === LEAVING) return;
      setError(result);
    } catch {
      setError('We could not reach the server. Check your connection and try again.');
    }
    setPending(false);
  };
  return { pending, error, setError, onSubmit };
}

/**
 * method="post" so a submit before the script loads never puts a password in the address bar;
 * the button stays disabled until then, and typed text is left alone (inputs are uncontrolled).
 */
export function AuthForm({ onSubmit, pending, error, submitLabel, children }: { onSubmit: (e: FormEvent<HTMLFormElement>) => void; pending: boolean; error: string | null; submitLabel: string; children: ReactNode }) {
  const hydrated = useHydrated();
  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      {children}
      <p role="alert" className="font-semibold text-down empty:hidden">{error}</p>
      <Button type="submit" pending={pending} disabled={!hydrated}>{submitLabel}</Button>
    </form>
  );
}
