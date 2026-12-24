import 'server-only';
import type { InstrumentRef } from '@/contracts';
import type { Instrument } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { parseSymbol, toRef, type Resolved } from '@/server/market/instruments';
import { rankMatches } from '@/server/market/search-rank';

/** Suggestions are looked up for this many different unknown names in one file. A real export has a few at most. */
const MAX_SUGGESTED = 50;
export interface Wanted { symbol: string; isin: string | null }
const keyOf = (w: Wanted) => `${w.isin ?? ''}|${w.symbol}`;

/**
 * `resolveInstrument` for a whole file, with the same rules, in two queries however many lines there are.
 * A name that only begins like a listed company, or has a small slip in it, brings suggestions. Anything else brings none.
 */
export async function matchAll(wanted: readonly Wanted[]): Promise<(w: Wanted) => Resolved> {
  const items = [...new Map(wanted.map((w) => [keyOf(w), { ...w, ...parseSymbol(w.symbol), raw: w.symbol.trim() }])).values()];
  const symbols = [...new Set(items.flatMap((i) => [i.symbol, ...(i.isin ? [i.isin] : [])]))];
  const names = [...new Set(items.map((i) => i.raw.toLowerCase()))];
  const known = items.length === 0 ? [] : await db.$queryRaw<Instrument[]>`
    SELECT id, exchange, symbol, name, country, currency, entity_type AS "entityType", sector, coverage, isin, phase FROM instruments
    WHERE symbol = ANY(${symbols}::text[]) OR isin = ANY(${symbols}::text[]) OR lower(name) = ANY(${names}::text[]) ORDER BY id`;

  const group = (key: (i: Instrument) => string | null) => { const map = new Map<string, Instrument[]>(); for (const i of known) { const k = key(i); if (k) map.set(k, [...(map.get(k) ?? []), i]); } return map; };
  const [byIsin, bySymbol, byName] = [group((i) => i.isin), group((i) => i.symbol), group((i) => i.name.toLowerCase())];
  const some = (list: Instrument[], n = 5): InstrumentRef[] => list.slice(0, n).map(toRef);

  const results = new Map<string, Resolved>();
  const unknown: typeof items = [];
  for (const i of items) {
    const isinHit = i.isin ? byIsin.get(i.isin) ?? [] : [];
    const inScope = (list: Instrument[] = []) => list.filter((x) => !i.exchange || x.exchange === i.exchange);
    const exact = [...new Map([...inScope(bySymbol.get(i.symbol)), ...inScope(byIsin.get(i.symbol))].map((x) => [x.id, x])).values()];
    const named = inScope(byName.get(i.raw.toLowerCase()));
    const only = isinHit.length === 1 ? isinHit : exact.length > 0 ? exact : named;
    if (only.length === 1) results.set(keyOf({ symbol: i.raw, isin: i.isin }), { match: toRef(only[0]), candidates: [] });
    else if (exact.length > 1) results.set(keyOf({ symbol: i.raw, isin: i.isin }), { match: null, candidates: some(exact) });
    else unknown.push(i);
  }

  // Any exchange: "TITAN.BO" is most likely the company we list as NSE:TITAN, and the person decides.
  const asked = unknown.filter((i) => i.symbol.length >= 3).slice(0, MAX_SUGGESTED);
  if (asked.length > 0) {
    const near = await db.$queryRaw<(Instrument & { asked: string })[]>`
      SELECT q.symbol AS asked, i.* FROM unnest(${asked.map((i) => i.symbol)}::text[]) AS q (symbol)
      CROSS JOIN LATERAL (
        SELECT id, exchange, symbol, name, country, currency, entity_type AS "entityType", sector, coverage, isin, phase FROM instruments
        WHERE starts_with(symbol, q.symbol) OR q.symbol <% name
        ORDER BY starts_with(symbol, q.symbol) DESC, word_similarity(q.symbol, name) DESC, length(symbol), id LIMIT 40) AS i`;
    for (const i of asked) results.set(keyOf({ symbol: i.raw, isin: i.isin }), { match: null, candidates: rankMatches(near.filter((n) => n.asked === i.symbol), i.symbol, i.symbol).slice(0, 5).map(toRef) });
  }
  return (w) => results.get(keyOf({ symbol: w.symbol.trim(), isin: w.isin })) ?? { match: null, candidates: [] };
}
