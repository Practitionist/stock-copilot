'use client';
import { useState } from 'react';
import type { ApiError } from '@/contracts';

/** A refusal from one of our own API routes. `reason` is the machine-readable detail some of them add. */
export class ApiFailure extends Error {
  constructor(message: string, readonly code: string, readonly reason?: string) { super(message); this.name = 'ApiFailure'; }
}

export async function api<T>(url: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method, cache: 'no-store',
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  }).catch(() => null);
  if (!res) throw new ApiFailure('We could not reach the server. Check your connection and try again.', 'UNAVAILABLE');
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (data as ApiError | null)?.error;
    const details = error?.details as { reason?: string } | { path: string; message: string }[] | undefined;
    const fields = Array.isArray(details) ? ` ${details.map((d) => `${d.path}: ${d.message}`).join('. ')}` : '';
    throw new ApiFailure(`${error?.message ?? 'That did not work. Please try again.'}${fields}`, error?.code ?? 'INTERNAL', Array.isArray(details) ? undefined : details?.reason);
  }
  return data as T;
}

/** One action at a time, with the message to show if it fails. `run` resolves to true on success. */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    setPending(true);
    setError(null);
    try { await work(); return true; } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work. Please try again.');
      return false;
    } finally { setPending(false); }
  };
  return { pending, error, setError, run };
}

/** For server actions: turns a refusal into a thrown error, so `useAction` shows it. */
export async function unwrap<T>(result: Promise<{ ok: true; data: T } | { ok: false; error: string }>): Promise<T> {
  const answer = await result;
  if (!answer.ok) throw new Error(answer.error);
  return answer.data;
}
