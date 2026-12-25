import 'server-only';
import { env } from '@/server/env';
import { AppError } from '@/server/lib/errors';
import { visibleLicences } from '@/server/policy';
import { annualReportsProvider } from './annual-reports/adapter';
import { indiaVendorProvider } from './india-vendor/adapter';
import { secEdgarProvider } from './sec/adapter';
import type { Capability, CapabilityMap, MarketDataProvider, ProviderInstrument } from './types';

/** Order matters: a licensed Indian feed, once connected, comes before the companies' own reports, and those before their US filings. */
const registry: MarketDataProvider[] = [indiaVendorProvider, annualReportsProvider, secEdgarProvider];

/** Tests only: adds a provider, and returns a function that removes it. */
export function registerProviderForTests(provider: MarketDataProvider): () => void {
  if (env().NODE_ENV === 'production') throw new Error('registerProviderForTests is not available in production');
  registry.unshift(provider);
  return () => { registry.splice(registry.indexOf(provider), 1); };
}

export type Resolution<C extends Capability> = { provider: MarketDataProvider; run: CapabilityMap[C] } | { provider: null; reason: string };

/**
 * The only way to reach a data source. A provider is refused when its licence may not be shown in this
 * environment, so UNLICENSED and TEST data can never even be fetched in production.
 */
export function resolveProvider<C extends Capability>(capability: C, instrument: ProviderInstrument): Resolution<C> {
  const allowed = visibleLicences();
  let reason: string | null = null;
  for (const provider of registry) {
    const run = provider.capabilities[capability];
    if (!run || !provider.covers(instrument)) continue;
    if (!allowed.includes(provider.licence)) { reason ??= `${provider.label} is not licensed for use here.`; continue; }
    const notReady = provider.notReadyReason();
    if (notReady) { reason ??= notReady; continue; }
    return { provider, run: run as CapabilityMap[C] };
  }
  return { provider: null, reason: reason ?? NO_SOURCE[capability] };
}

export function requireProvider<C extends Capability>(capability: C, instrument: ProviderInstrument) {
  const found = resolveProvider(capability, instrument);
  if (!found.provider) throw new AppError('NOT_CONFIGURED', found.reason);
  return found;
}

const NO_SOURCE: Record<Capability, string> = {
  profile: 'We have no licensed source for this company’s profile.',
  statements: 'We have no licensed source for this company’s financial statements.',
  filings: 'We have no source for this company’s filings.',
  events: 'We have no source for this company’s events.',
  shareholding: 'We have no licensed source for this company’s shareholding.',
  bars: 'We have no licensed price source for this market yet.',
};
