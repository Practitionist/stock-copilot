import type { AskRequest, CopilotEvent } from '@/contracts';
import { OFFLINE, readError, RequestError } from '@/features/copilot/http';
import { forgetQuestion, rememberQuestion } from '@/features/copilot/pending-question';
import { readEvents } from '@/features/copilot/stream';

/**
 * Sends the first question and gives the address of its conversation as soon as the server has stored it. The work goes
 * on there: leaving this page does not stop it, and the conversation shows the answer when it lands.
 */
export async function askFirst(question: string): Promise<string> {
  const conversationId = crypto.randomUUID();
  rememberQuestion(conversationId, question);
  const body: AskRequest = { question, depth: 'quick', instrumentIds: [], includePortfolio: false, idempotencyKey: crypto.randomUUID(), newConversationId: conversationId };
  try {
    const res = await fetch('/api/copilot', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', accept: 'text/event-stream' }, body: JSON.stringify(body) });
    if (!res.ok || !res.body) throw await readError(res);
    const stream = res.body;
    await new Promise<void>((resolve, reject) => {
      const take = (e: CopilotEvent) => { if (e.type === 'started' || e.type === 'done') resolve(); else if (e.type === 'error') reject(new RequestError(e.code, e.message, 0)); };
      readEvents(stream, take).then(() => reject(new RequestError('OFFLINE', OFFLINE, 0)), reject);
    });
  } catch (e) {
    forgetQuestion(conversationId);
    throw e instanceof RequestError ? e : new RequestError('OFFLINE', OFFLINE, 0);
  }
  return `/ask/${conversationId}`;
}
