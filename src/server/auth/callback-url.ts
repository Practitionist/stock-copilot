/** Only same-origin paths survive, so a crafted link cannot send someone to another site after sign-in. Pure: safe in the browser. */
export function safeCallbackUrl(value: string | null | undefined, fallback = '/home'): string {
  if (!value || !value.startsWith('/') || /[\\\u0000-\u001f]/.test(value)) return fallback;
  const base = 'http://internal.invalid';
  try {
    const url = new URL(value, base);
    if (url.origin !== base || url.pathname.startsWith('//')) return fallback;
    // Sending someone back to sign-in, or to a raw API response, is never useful.
    if (/^\/(login|signup|api)(\/|$)/.test(url.pathname)) return fallback;
    return url.pathname + url.search + url.hash;
  } catch { return fallback; }
}
