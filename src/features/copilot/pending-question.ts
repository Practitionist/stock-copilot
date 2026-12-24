/**
 * The question just sent, kept in this tab until its answer has an address that works. A refresh in the first
 * second can reach the server before the question does; then this is all that is left of it.
 * The cookie says only that this browser made the address a moment ago, so the server knows whether waiting makes sense.
 */
const key = (conversationId: string) => `ask:${conversationId}`;
export const NEW_ADDRESS_COOKIE = 'ask-new';
const cookie = (value: string, seconds: number) => { document.cookie = `${NEW_ADDRESS_COOKIE}=${value}; path=/ask; max-age=${seconds}; samesite=lax`; };
export function rememberQuestion(conversationId: string, text: string): void {
  cookie(conversationId, 60);
  try { sessionStorage.setItem(key(conversationId), text); } catch { /* private mode: only the safety net is lost */ }
}
export const recallQuestion = (conversationId: string): string | null => { try { return sessionStorage.getItem(key(conversationId)); } catch { return null; } };
export function forgetQuestion(conversationId: string): void {
  cookie('', 0);
  try { sessionStorage.removeItem(key(conversationId)); } catch { /* nothing was kept */ }
}
