/** Public pages that say something useful without company data. On a preview without a database only these open (src/proxy.ts). */
export const PAGES_WITHOUT_DATA = ['/', '/pricing', '/methodology', '/methodology/answers', '/legal/terms', '/legal/privacy', '/legal/disclaimer', '/legal/data-sources', '/legal/grievance'] as const;
/** What search engines are told about. */
export const PUBLIC_PAGES = [...PAGES_WITHOUT_DATA, '/companies', '/corrections'] as const;
