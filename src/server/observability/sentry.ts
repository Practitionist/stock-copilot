import type { Breadcrumb, ErrorEvent } from '@sentry/nextjs';

/**
 * Shared by server and browser. Sentry gets the error type, stack and request id. It never gets
 * request bodies, cookies, query strings, user details, console output or local variables.
 */
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const TOKEN = /\b(?:sk|pk|rzp|vck|re)[-_][\w-]{8,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+|\bpostgres(?:ql)?:\/\/\S+/g;
/** Quoted text in an error message can be something a user typed. */
const QUOTED = /(["'`“‘])(?:(?!\1)[^\n]){25,}(?:\1|[”’])/g;
export const scrubText = (s: string) => s.replace(TOKEN, '[secret]').replace(EMAIL, '[email]').replace(QUOTED, '[text]').slice(0, 300);
const stripQuery = (url: string) => url.split(/[?#]/)[0];

export function scrubBreadcrumb(b: Breadcrumb): Breadcrumb | null {
  if (b.category === 'console' || b.category?.startsWith('ui.')) return null;
  const url = typeof b.data?.url === 'string' ? stripQuery(b.data.url) : undefined;
  return { type: b.type, category: b.category, level: b.level, timestamp: b.timestamp, data: { ...(url ? { url } : {}), ...(b.data?.method ? { method: b.data.method } : {}), ...(b.data?.status_code ? { status_code: b.data.status_code } : {}) } };
}
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const clean: ErrorEvent = { ...event };
  delete clean.user; delete clean.extra; delete clean.server_name; delete clean.request;
  if (event.message) clean.message = scrubText(event.message);
  if (event.request) clean.request = { method: event.request.method, url: event.request.url ? stripQuery(event.request.url) : undefined };
  if (event.exception) clean.exception = { values: event.exception.values?.map((v) => ({
    ...v, value: v.value ? scrubText(v.value) : v.value,
    stacktrace: v.stacktrace ? { ...v.stacktrace, frames: v.stacktrace.frames?.map((f) => { const frame = { ...f }; delete frame.vars; return frame; }) } : v.stacktrace,
  })) };
  clean.breadcrumbs = event.breadcrumbs?.flatMap((b) => scrubBreadcrumb(b) ?? []);
  return clean;
}

export const sentryOptions = (dsn: string, environment: string) => ({
  dsn, environment, tracesSampleRate: 0, attachStacktrace: true, maxBreadcrumbs: 20, sendClientReports: false,
  dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, graphQL: { document: false, variables: false }, genAI: { inputs: false, outputs: false }, mcp: { inputs: false, outputs: false } },
  beforeSend: scrubEvent, beforeBreadcrumb: scrubBreadcrumb,
});
