import { copilotEventSchema, type CopilotEvent } from '../../contracts/copilot.ts';

/** Splits a server-sent event stream into events. Keeps the unfinished tail between calls. */
export function createEventParser(): (chunk: string) => CopilotEvent[] {
  let buffer = '';
  return (chunk) => {
    buffer += chunk.replace(/\r/g, '');
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    return parts.flatMap((part) => {
      const data = part.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
      if (!data) return []; // comments and keep-alives
      let json: unknown;
      try { json = JSON.parse(data); } catch { return []; }
      const event = copilotEventSchema.safeParse(json);
      return event.success ? [event.data] : [];
    });
  };
}

/** Reads a response body to its end. Resolves to true when a final event (done or error) arrived. */
export async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (event: CopilotEvent) => void): Promise<boolean> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parse = createEventParser();
  let finished = false;
  const take = (text: string) => { for (const e of parse(text)) { if (e.type === 'done' || e.type === 'error') finished = true; onEvent(e); } };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    take(decoder.decode(value, { stream: true }));
  }
  take(`${decoder.decode()}\n\n`);
  return finished;
}
