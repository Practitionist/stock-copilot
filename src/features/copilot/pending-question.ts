/**
 * The question just sent, kept in this tab until its answer has an address that works. A refresh in the first
 * second can reach the server before the question does; then this is all that is left of it.
 */
const key = (conversationId: string) => `ask:${conversationId}`;
export const rememberQuestion = (conversationId: string, text: string): void => { try { sessionStorage.setItem(key(conversationId), text); } catch { /* private mode: only the safety net is lost */ } };
export const recallQuestion = (conversationId: string): string | null => { try { return sessionStorage.getItem(key(conversationId)); } catch { return null; } };
export const forgetQuestion = (conversationId: string): void => { try { sessionStorage.removeItem(key(conversationId)); } catch { /* nothing was kept */ } };
