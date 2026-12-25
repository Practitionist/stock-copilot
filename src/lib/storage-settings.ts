/** File storage needs all of these, or none. Read by the build script too, so this imports nothing. */
export const STORAGE_SETTINGS = ['STORAGE_ENDPOINT', 'STORAGE_REGION', 'STORAGE_BUCKET', 'STORAGE_ACCESS_KEY_ID', 'STORAGE_SECRET_ACCESS_KEY'] as const;

type Setting = (typeof STORAGE_SETTINGS)[number];
/** What Vercel's Neon integration calls them. It names no bucket, because a person creates that one. */
const FROM_NEON = { STORAGE_ENDPOINT: 'AWS_ENDPOINT_URL_S3', STORAGE_REGION: 'AWS_REGION', STORAGE_ACCESS_KEY_ID: 'AWS_ACCESS_KEY_ID', STORAGE_SECRET_ACCESS_KEY: 'AWS_SECRET_ACCESS_KEY' } as const;
const read = (vars: object, name: string) => { const v = (vars as Record<string, unknown>)[name]; return typeof v === 'string' ? v.trim() || undefined : undefined; };

/**
 * The five settings. When a bucket is named and nothing else, the rest comes from Neon's own names, all of it or none:
 * a key of one store must never be used with the address of another.
 */
export function storageVars(vars: object): Partial<Record<Setting, string>> {
  const own = Object.fromEntries(STORAGE_SETTINGS.flatMap((name) => { const v = read(vars, name); return v ? [[name, v]] : []; })) as Partial<Record<Setting, string>>;
  if (!own.STORAGE_BUCKET || Object.keys(own).length > 1) return own;
  const neon = Object.entries(FROM_NEON).map(([name, theirs]) => [name, read(vars, theirs)] as const);
  return neon.every(([, value]) => value) ? { ...own, ...Object.fromEntries(neon) } : own;
}

/** The names still to be set when only some are. Blank counts as not set. */
export function missingStorage(vars: object): Setting[] {
  const have = storageVars(vars), missing = STORAGE_SETTINGS.filter((name) => !have[name]);
  return missing.length === STORAGE_SETTINGS.length ? [] : missing;
}
