import 'server-only';
import { env } from '@/server/env';
import { AppError } from '@/server/lib/errors';
import type { MarketDataProvider, ProviderInstrument } from '../types';
import { mapBars, mapEvents, mapFilings, mapProfile, mapShareholding, mapStatements } from './schema';

const SOURCE = 'india-vendor';

function notReadyReason(): string | null {
  const e = env();
  if (!e.INDIA_VENDOR_BASE_URL || !e.INDIA_VENDOR_API_KEY) return 'Indian company data needs a licensed vendor, which is not connected yet.';
  // The reference is the contract that lets us store and display the data. No contract, no requests.
  if (!e.INDIA_VENDOR_LICENCE_REF) return 'The Indian data vendor has no licence reference on file, so it is switched off.';
  if (!e.INDIA_VENDOR_BASE_URL.startsWith('https://')) return 'The Indian data vendor address must use https.';
  return null;
}

async function call(instrument: ProviderInstrument, path: string): Promise<unknown> {
  const reason = notReadyReason();
  if (reason) throw new AppError('NOT_CONFIGURED', reason);
  const e = env();
  const url = `${e.INDIA_VENDOR_BASE_URL!.replace(/\/$/, '')}/companies/${encodeURIComponent(instrument.isin!)}${path}`;
  // Redirects are refused so the API key can only ever reach the configured host.
  const res = await fetch(url, { headers: { authorization: `Bearer ${e.INDIA_VENDOR_API_KEY!}`, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(30_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`India vendor request failed with status ${res.status}`);
  return res.json();
}
const read = <T>(path: string, map: (raw: unknown) => T, empty: T) => async (i: ProviderInstrument): Promise<T> => {
  const raw = await call(i, path);
  return raw === null ? empty : map(raw);
};

/** Placeholder for the vendor we will sign. The wire format is assumed: see schema.ts. */
export const indiaVendorProvider: MarketDataProvider = {
  id: SOURCE, label: 'Licensed India vendor', licence: 'COMMERCIAL',
  notReadyReason,
  covers: (i) => i.country === 'IN' && Boolean(i.isin),
  capabilities: {
    profile: read('', mapProfile, null),
    statements: async (i) => ({ statements: await read('/statements', (raw) => mapStatements(raw, SOURCE), [])(i), filings: [] }),
    filings: read('/filings', mapFilings, []),
    events: read('/events', mapEvents, []),
    shareholding: read('/shareholding', mapShareholding, []),
    bars: async (i, from, to) => read(`/bars?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, mapBars, [])(i),
  },
};
