import 'server-only';

/**
 * The /dev pages are for building. A production server does not have them, unless it is one of our own test runs, which
 * sets DEV_PAGES. Never on Vercel.
 */
export const devPagesAllowed = (): boolean => process.env.NODE_ENV !== 'production' || (process.env.DEV_PAGES === 'on' && !process.env.VERCEL);
