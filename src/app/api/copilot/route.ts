import { after } from 'next/server';
import { askRequestSchema, type CopilotEvent } from '@/contracts';
import { CLEAR_WAITING } from '@/features/landing/waiting-question';
import { aiService, throttleFreeDeep, throttlePlans } from '@/server/ai';
import { AppError } from '@/server/lib/errors';
import { log } from '@/server/lib/log';
import { route } from '@/server/lib/route';
import { flushTraces } from '@/server/observability';

export const maxDuration = 300;
const KEEP_ALIVE_MS = 15_000;

/** Keeps a serverless instance awake until the work is saved. Outside a Next.js request (tests) there is nothing to extend. */
function finishInBackground(work: Promise<void>) { try { after(() => work); } catch { void work; } }

/**
 * Streams progress, then the checked answer. A dropped connection does not stop the work: the same
 * idempotency key, or GET /api/runs/[id], returns the result. DELETE /api/runs/[id] stops it.
 */
export const POST = route({ access: 'session', body: askRequestSchema, limit: { max: 20, windowSec: 60 } }, async ({ body, user, req, requestId }) => {
  await throttlePlans(user.id, body, req);
  const encoder = new TextEncoder();
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (text: string) => { if (!open) return; try { controller.enqueue(encoder.encode(text)); } catch { open = false; } };
      const emit = (event: CopilotEvent) => write(`data: ${JSON.stringify(event)}\n\n`);
      const beat = setInterval(() => write(': keep-alive\n\n'), KEEP_ALIVE_MS);
      const work = aiService.ask({ userId: user.id, request: body, signal: new AbortController().signal, emit, beforeReport: () => throttleFreeDeep(user.id, req) })
        .catch((error: unknown) => {
          const known = error instanceof AppError ? error : null;
          if (!known) log.error('copilot.unhandled', { error: error instanceof Error ? error.name : 'unknown' });
          emit({ type: 'error', code: known?.code ?? 'INTERNAL', message: known?.message ?? 'Something went wrong on our side. Please try again.' });
        })
        .finally(async () => {
          clearInterval(beat);
          if (open) { open = false; try { controller.close(); } catch { /* the reader has gone */ } }
          await flushTraces();
        });
      finishInBackground(work);
    },
    cancel() { open = false; },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'private, no-store, no-transform', 'x-accel-buffering': 'no', 'x-request-id': requestId, 'set-cookie': CLEAR_WAITING } });
});
