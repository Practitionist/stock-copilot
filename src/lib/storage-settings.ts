/** File storage needs all of these, or none. Read by the build script too, so this imports nothing. */
export const STORAGE_SETTINGS = ['STORAGE_ENDPOINT', 'STORAGE_REGION', 'STORAGE_BUCKET', 'STORAGE_ACCESS_KEY_ID', 'STORAGE_SECRET_ACCESS_KEY'] as const;

/** The names still to be set when only some are. Blank counts as not set. */
export function missingStorage(vars: Partial<Record<(typeof STORAGE_SETTINGS)[number], string>>): (typeof STORAGE_SETTINGS)[number][] {
  const missing = STORAGE_SETTINGS.filter((name) => !vars[name]?.trim());
  return missing.length === STORAGE_SETTINGS.length ? [] : missing;
}
