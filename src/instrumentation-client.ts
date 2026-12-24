import { config } from 'zod/v4/core';

// Zod speeds itself up by trying to build code from text, which our content policy refuses. Told not to, it does not try.
config({ jitless: true });

/** Browser errors, only when NEXT_PUBLIC_SENTRY_DSN is set at build time. No replay, no tracing, no user details. */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  Promise.all([import('@sentry/nextjs'), import('@/server/observability/sentry')])
    .then(([Sentry, { sentryOptions }]) => { Sentry.init(sentryOptions(dsn, process.env.NODE_ENV)); })
    .catch(() => undefined); // an ad blocker must never break the page
}
