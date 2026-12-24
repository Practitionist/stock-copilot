import type { Instrumentation } from 'next';

/** Runs once per server instance. With no DSN and no Langfuse keys, nothing is sent. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { env } = await import('@/server/env');
  const { SENTRY_DSN, NODE_ENV } = env();
  if (SENTRY_DSN) {
    const [Sentry, { sentryOptions }] = await Promise.all([import('@sentry/nextjs'), import('@/server/observability/sentry')]);
    Sentry.init(sentryOptions(SENTRY_DSN, NODE_ENV));
  }
  const { initLangfuse } = await import('@/server/observability/langfuse');
  initLangfuse();
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || !process.env.SENTRY_DSN) return;
  const Sentry = await import('@sentry/nextjs');
  // Headers can hold a session cookie, so only the path without its query is passed on.
  Sentry.captureRequestError(error, { path: request.path.split('?')[0], method: request.method, headers: {} }, context);
};
