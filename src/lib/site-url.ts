type Vars = Record<string, string | undefined>;

/**
 * The addresses of a Vercel preview: the one that follows its branch, then the one of this build alone. Neither is a
 * secret and both are only known while it is being built, so next.config.ts fixes them into the bundle as PREVIEW_URLS.
 * A preview without an address stops the build, because it would otherwise fall back to the production address.
 */
export function previewUrls(vars: Vars): string[] {
  if (vars.VERCEL_ENV !== 'preview') return [];
  const hosts = [...new Set([vars.VERCEL_BRANCH_URL, vars.VERCEL_URL].map((host) => host?.trim()).filter((host) => host))];
  if (hosts.length === 0) throw new Error('This preview does not know its own address. Turn on "Automatically expose System Environment Variables" in the Vercel project.');
  return hosts.map((host) => `https://${host}`);
}

/** Every address this deployment answers at, the main one first. Sign-in trusts exactly these. */
export function siteUrls(preview = process.env.PREVIEW_URLS ?? '', vars: Vars = process.env): [string, ...string[]] {
  const [first, ...rest] = preview.split(' ').filter(Boolean);
  // A preview may inherit the production setting, so its own addresses win.
  if (first) return [first, ...rest];
  const production = vars.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return [vars.NEXT_PUBLIC_APP_URL?.trim() || (production ? `https://${production}` : 'http://localhost:3000')];
}
export const siteUrl = (): string => siteUrls()[0];
