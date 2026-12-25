import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Stands where Next keeps answers, so a test can see what unstable_cache keeps. It holds text, as the real one does.
 * Import it before anything that imports next/cache: Next looks for AsyncLocalStorage once, when it is loaded.
 */
const world = globalThis as { AsyncLocalStorage?: unknown; __incrementalCache?: unknown };
world.AsyncLocalStorage ??= AsyncLocalStorage;

export const kept = new Map<string, string>();
export const nextCache = (on: boolean) => {
  kept.clear();
  if (!on) { delete world.__incrementalCache; return; }
  world.__incrementalCache = {
    generateSimpleCacheKey: async (key: string) => key,
    get: async (key: string) => (kept.has(key) ? { isStale: false, value: { kind: 'FETCH', data: { body: kept.get(key) } } } : null),
    set: async (key: string, value: { data: { body: string } }) => { kept.set(key, value.data.body); },
  };
};
