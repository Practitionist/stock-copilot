import { apiErrorSchema } from '@/contracts';

/** An error the API explained. `message` is written for users and can be shown as is. */
export class RequestError extends Error {
  constructor(readonly code: string, message: string, readonly status: number, readonly details?: unknown) { super(message); this.name = 'RequestError'; }
}
export const OFFLINE = 'We could not reach the site. Check your connection and try again.';

export async function readError(res: Response): Promise<RequestError> {
  const parsed = apiErrorSchema.safeParse(await res.json().catch(() => null));
  if (parsed.success) return new RequestError(parsed.data.error.code, parsed.data.error.message, res.status, parsed.data.error.details);
  return new RequestError('INTERNAL', 'Something went wrong on our side. Please try again.', res.status);
}

/** JSON in, JSON out. Throws RequestError with a message that is safe to show. */
export async function request<T>(url: string, init: { method?: string; body?: unknown; signal?: AbortSignal; /** Finishes even if the page is left. */ keepalive?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'), signal: init.signal, keepalive: init.keepalive,
      ...(init.body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) }),
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new RequestError('OFFLINE', OFFLINE, 0);
  }
  if (!res.ok) throw await readError(res);
  return (res.status === 204 ? undefined : await res.json().catch(() => undefined)) as T;
}
export const errorText = (error: unknown): string => (error instanceof RequestError ? error.message : 'Something went wrong. Please try again.');
