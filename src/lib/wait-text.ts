import { plural } from './plural.ts';

/** How long until a limit lets someone through, rounded up so that waiting this long is always enough. */
export const waitText = (seconds: number): string =>
  seconds < 60 ? plural(Math.max(1, Math.ceil(seconds)), 'second') : seconds < 3600 ? plural(Math.ceil(seconds / 60), 'minute') : plural(Math.ceil(seconds / 3600), 'hour');
