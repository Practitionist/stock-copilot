/**
 * A question typed before the person can ask it, for example on the front page. It waits in a cookie that only our
 * server reads, so it is in no address, no server log and no script. Asking anything clears it.
 */
export const WAITING_COOKIE = 'waiting-question';
/** Long enough to create an account and confirm an email address. */
const SECONDS = 3600;
/** Browsers drop a cookie above 4096 bytes. Letters outside English take up to nine once encoded. */
const MOST_BYTES = 3600;

export function tidyQuestion(raw: unknown): string | null {
  let text = typeof raw === 'string' ? [...raw.replace(/\s+/g, ' ').trim().toWellFormed()] : [];
  while (encodeURIComponent(text.join('')).length > MOST_BYTES) text = text.slice(0, Math.floor(text.length * 0.9));
  return text.join('') || null;
}
/** Lax and not strict: the way back from signing in with Google starts on another site, and the question must survive it. */
export const waitingCookie = (secure: boolean) => ({ httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: SECONDS }) as const;
export const CLEAR_WAITING = `${WAITING_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
