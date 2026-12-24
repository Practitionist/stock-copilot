import { init } from '@sentry/nextjs';
import { sentryOptions } from './sentry';

/** On its own and by name, so that the parts we do not use, replay and tracing among them, are left out of the download. */
export const start = (dsn: string, environment: string): void => { init(sentryOptions(dsn, environment)); };
