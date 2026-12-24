import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import type { Instrument } from '@/generated/prisma/client';
import type { InstrumentRef } from '@/contracts';
import { displayName } from '@/lib/company-name';
import { db } from '@/server/db';
import { likeEscape } from '@/server/lib/like';
import { US_LISTINGS } from './providers/sec/india';
import { compact, NICKNAMES, rankMatches, type Searchable } from './search-rank';

type InstrumentFields = Pick<Instrument, 'id' | 'exchange' | 'symbol' | 'name' | 'country' | 'currency' | 'entityType' | 'sector' | 'coverage'>;
/** The one place a stored company becomes what screens and answers see, so the tidied name is the same everywhere. */
export const toRef = (i: InstrumentFields): InstrumentRef => ({
  id: i.id, exchange: i.exchange, symbol: i.symbol, name: displayName(i.name), country: i.country === 'IN' ? 'IN' : 'US', currency: i.currency === 'INR' ? 'INR' : 'USD', entityType: i.entityType, sector: i.sector, coverage: i.coverage,
});

const SUFFIX: Record<string, string> = { NS: 'NSE', NSE: 'NSE', BO: 'BSE', BSE: 'BSE' };
/** Understands "NSE:TITAN", "TITAN.NS", "titan" and an ISIN. */
export function parseSymbol(raw: string): { symbol: string; exchange: string | null } {
  const text = raw.trim().toUpperCase();
  const prefixed = /^(NSE|BSE|NASDAQ|NYSE|AMEX|OTC):(.+)$/.exec(text);
  if (prefixed) return { exchange: prefixed[1], symbol: prefixed[2].trim() };
  const suffixed = /^(.+)\.(NS|NSE|BO|BSE)$/.exec(text);
  if (suffixed) return { exchange: SUFFIX[suffixed[2]], symbol: suffixed[1] };
  return { exchange: null, symbol: text };
}

const COLUMNS = Prisma.sql`id, exchange, symbol, name, country, currency, entity_type AS "entityType", sector, coverage`;

/** Enough rows for the ranking to choose from, whatever was typed. */
const CANDIDATES = 200;
/** Same rule as `compact` in search-rank.ts: letters and digits only, without "and". */
const COMPACT_NAME = Prisma.sql`regexp_replace(regexp_replace(lower(name), '\\mand\\M', '', 'g'), '[^[:alnum:]]', '', 'g')`;

/** Finds companies by symbol, ISIN, name or nickname. Spaces, dots, "&" and small typing slips do not matter. See search-rank.ts for the order. A US unit whose figures sit on the Indian listing comes last. */
export async function searchInstruments(q: string, opts: { country?: 'IN' | 'US'; limit?: number } = {}): Promise<InstrumentRef[]> {
  const text = q.trim().slice(0, 80);
  const { symbol, exchange } = parseSymbol(text);
  const name = exchange ? symbol : text;
  const key = compact(name);
  if (!key) return [];
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 50);
  const starts = Prisma.sql`${COMPACT_NAME} LIKE ${`${likeEscape(key)}%`}`;
  const where = [
    Prisma.sql`(symbol = ${symbol} OR isin = ${symbol} OR id = ${NICKNAMES[key] ?? ''} OR symbol ILIKE ${`${likeEscape(symbol)}%`} OR regexp_replace(lower(symbol), '[^[:alnum:]]', '', 'g') LIKE ${`${likeEscape(key)}%`} OR ${starts} OR word_similarity(${name}, name) > 0.25)`,
    ...(opts.country ? [Prisma.sql`country = ${opts.country}`] : []),
    ...(exchange ? [Prisma.sql`exchange = ${exchange}`] : []),
  ];
  const rows = await db.$queryRaw<(InstrumentFields & Searchable)[]>`
    SELECT ${COLUMNS}, isin, phase FROM instruments WHERE ${Prisma.join(where, ' AND ')}
    ORDER BY (symbol = ${symbol} OR isin IS NOT DISTINCT FROM ${symbol} OR id = ${NICKNAMES[key] ?? ''}) DESC, (${starts}) DESC, word_similarity(${name}, name) DESC, coverage DESC, phase, length(symbol), id
    LIMIT ${CANDIDATES}`;
  return rankMatches(rows, name, symbol, US_LISTINGS).slice(0, limit).map(toRef);
}

export interface Resolved { match: InstrumentRef | null; candidates: InstrumentRef[] }
/**
 * Used by imports and the copilot. It matches only when there is exactly one possible reading;
 * "HAL" listed in two countries, or a name we only roughly recognise, comes back as candidates to choose from.
 */
export async function resolveInstrument(raw: string, hint: { isin?: string | null; country?: 'IN' | 'US' } = {}): Promise<Resolved> {
  if (hint.isin) {
    const byIsin = await db.instrument.findMany({ where: { isin: hint.isin.trim().toUpperCase() }, take: 5 });
    if (byIsin.length === 1) return { match: toRef(byIsin[0]), candidates: [] };
  }
  const { symbol, exchange } = parseSymbol(raw);
  if (!symbol) return { match: null, candidates: [] };
  const scope = { ...(exchange ? { exchange } : {}), ...(hint.country ? { country: hint.country } : {}) };
  const exact = await db.instrument.findMany({ where: { ...scope, OR: [{ symbol }, { isin: symbol }] }, take: 5 });
  if (exact.length === 1) return { match: toRef(exact[0]), candidates: [] };
  if (exact.length > 1) return { match: null, candidates: exact.map(toRef) };
  const byName = await db.instrument.findMany({ where: { ...scope, name: { equals: likeEscape(raw.trim()), mode: 'insensitive' } }, take: 5 });
  if (byName.length === 1) return { match: toRef(byName[0]), candidates: [] };
  return { match: null, candidates: await searchInstruments(symbol, { country: hint.country, limit: 5 }) };
}

export async function getInstrument(id: string): Promise<InstrumentRef | null> {
  const row = await db.instrument.findUnique({ where: { id } });
  return row ? toRef(row) : null;
}
