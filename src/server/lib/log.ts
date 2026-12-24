import { AsyncLocalStorage } from 'node:async_hooks';
/** One request id joins logs, Sentry, Langfuse and AiRun rows. */
export const requestContext = new AsyncLocalStorage<{ requestId: string; userId?: string }>();
type Fields = Record<string, string | number | boolean | null | undefined>;
/** Structured logs. Pass ids and numbers only: never questions, answers, holdings, emails or tokens. */
function write(level: 'info' | 'warn' | 'error', event: string, fields: Fields = {}) {
  console[level](JSON.stringify({ level, event, time: new Date().toISOString(), requestId: requestContext.getStore()?.requestId, ...fields }));
}
export const log = { info: (e: string, f?: Fields) => write('info', e, f), warn: (e: string, f?: Fields) => write('warn', e, f), error: (e: string, f?: Fields) => write('error', e, f) };
