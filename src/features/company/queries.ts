import 'server-only';
import { cache } from 'react';
import type { CompanyView, InstrumentRef } from '@/contracts';
import { db } from '@/server/db';
import { marketService } from '@/server/market';
import { toRef } from '@/server/market/instruments';

export const BROWSE_PAGE = 30;
const REF = { id: true, exchange: true, symbol: true, name: true, country: true, currency: true, entityType: true, sector: true, coverage: true } as const;
export const toInstrument = toRef;
export const instrumentSelect = REF;

/** The company's own row. Known first, so everything else about it can be fetched at the same time. */
export const instrumentBySymbol = cache(async (exchange: string, symbol: string): Promise<(InstrumentRef & { industry: string | null }) | null> => {
  const row = await db.instrument.findUnique({ where: { exchange_symbol: { exchange: exchange.toUpperCase(), symbol: symbol.toUpperCase() } }, select: { ...REF, industry: true } });
  return row ? { ...toRef(row), industry: row.industry } : null;
});

/** Metadata and the page both need the company; one load per request is enough. */
export const companyBySymbol = cache(async (exchange: string, symbol: string): Promise<CompanyView | null> => {
  const ref = await instrumentBySymbol(exchange, symbol);
  const company = ref ? await marketService.getCompany(ref.id) : null;
  if (company?.instrument.country !== 'US') return company;
  // Promoters are an Indian concept. A US company cannot be missing a figure it is never asked for.
  return { ...company, metrics: company.metrics.filter((m) => !m.definition.key.startsWith('promoter_')) };
});

export async function browseCompanies(input: { market: 'IN' | 'US' | null; withData: boolean; page: number }): Promise<{ rows: InstrumentRef[]; total: number }> {
  const where = { ...(input.market ? { country: input.market } : {}), ...(input.withData ? { coverage: true } : {}) };
  const [rows, total] = await Promise.all([
    db.instrument.findMany({ where, select: REF, orderBy: [{ coverage: 'desc' }, { name: 'asc' }, { id: 'asc' }], take: BROWSE_PAGE, skip: (input.page - 1) * BROWSE_PAGE }),
    db.instrument.count({ where }),
  ]);
  return { rows: rows.map(toInstrument), total };
}

/** How many companies we list and hold figures for, by market. Shown so nobody has to guess. */
export async function coverageCounts(): Promise<Record<'IN' | 'US', { listed: number; withData: number }>> {
  const groups = await db.instrument.groupBy({ by: ['country', 'coverage'], _count: true });
  const of = (country: 'IN' | 'US') => {
    const mine = groups.filter((g) => g.country === country);
    return { listed: mine.reduce((n, g) => n + g._count, 0), withData: mine.find((g) => g.coverage)?._count ?? 0 };
  };
  return { IN: of('IN'), US: of('US') };
}

/** A few companies with figures, to start from. The chosen market comes first. */
export async function starterCompanies(market: 'IN' | 'US', take = 6): Promise<InstrumentRef[]> {
  const rows = await db.instrument.findMany({ where: { coverage: true }, select: REF, orderBy: [{ phase: 'asc' }, { name: 'asc' }], take: 60 });
  const refs = rows.map(toInstrument);
  return [...refs.filter((r) => r.country === market), ...refs.filter((r) => r.country !== market)].slice(0, take);
}

export const isWatching = async (userId: string, instrumentId: string): Promise<boolean> => (await db.watchlistItem.count({ where: { instrumentId, watchlist: { userId } } })) > 0;
