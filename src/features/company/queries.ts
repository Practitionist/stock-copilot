import 'server-only';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import type { InstrumentRef } from '@/contracts';
import { db } from '@/server/db';
import { toRef } from '@/server/market/instruments';
import { KEEP_SECONDS } from '@/server/market/kept';

export const BROWSE_PAGE = 30;
const REF = { id: true, exchange: true, symbol: true, name: true, country: true, currency: true, entityType: true, sector: true, coverage: true } as const;
export const toInstrument = toRef;
export const instrumentSelect = REF;

export type ListedCompany = InstrumentRef & { industry: string | null };
/** Carries an answer out of a cached function without keeping it. */
class NotKept extends Error { constructor(readonly company: ListedCompany | null) { super('not kept'); } }
/** What is kept is the same for every reader. */
const keptCompany = unstable_cache(async (exchange: string, symbol: string): Promise<ListedCompany> => {
  const row = await db.instrument.findUnique({ where: { exchange_symbol: { exchange, symbol } }, select: { ...REF, industry: true } });
  const company = row ? { ...toRef(row), industry: row.industry } : null;
  // A company we add, or load figures for, must show at once, so only one that has them is kept.
  if (!company?.coverage) throw new NotKept(company);
  return company;
}, ['listed-company-v1'], { revalidate: KEEP_SECONDS });

/** The company's own row. The page needs it before its first byte: the name, and whether there is such a company. */
export const instrumentBySymbol = cache(async (exchange: string, symbol: string): Promise<ListedCompany | null> => {
  try { return await keptCompany(exchange.toUpperCase(), symbol.toUpperCase()); } catch (e) { if (e instanceof NotKept) return e.company; throw e; }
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

/** A few companies with accounts, to start from. The chosen market comes first. */
export async function starterCompanies(market: 'IN' | 'US', take = 6): Promise<InstrumentRef[]> {
  const rows = await db.instrument.findMany({ where: { coverage: true, statements: { some: {} } }, select: REF, orderBy: [{ phase: 'asc' }, { name: 'asc' }], take: 60 });
  const refs = rows.map(toInstrument);
  return [...refs.filter((r) => r.country === market), ...refs.filter((r) => r.country !== market)].slice(0, take);
}

export const isWatching = async (userId: string, instrumentId: string): Promise<boolean> => (await db.watchlistItem.count({ where: { instrumentId, watchlist: { userId } } })) > 0;
