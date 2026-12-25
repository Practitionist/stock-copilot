/** Work that did not end in the time it was given. */
export class TooSlow extends Error {}
/** The work, or TooSlow after `ms`. The work itself goes on: whoever started it lets go of what it holds. */
export async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new TooSlow()), Math.max(1, ms)); })]); } finally { clearTimeout(timer); }
}
