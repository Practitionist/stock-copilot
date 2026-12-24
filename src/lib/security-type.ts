import type { InstrumentRef } from '../contracts/company.ts';

type Listed = Pick<InstrumentRef, 'id' | 'symbol' | 'name' | 'country' | 'coverage'>;
/** Listings whose symbol does not say what they are. */
const KNOWN: Record<string, string> = { 'NASDAQ:GOOG': 'Class C share', 'NYSE:AMJB': 'Exchange-traded note', 'NYSE:VYLD': 'Exchange-traded note' };

function fromSymbol({ id, symbol, name, country }: Listed): string | null {
  if (KNOWN[id]) return KNOWN[id];
  if (country !== 'US') return null;
  if (/-P[A-Z]?$/.test(symbol)) return 'Preference share';
  const share = /-([A-O])$/.exec(symbol)?.[1];
  if (share) return `Class ${share} share`;
  return /\bETFs?\b/i.test(name) ? 'ETF' : /\bETNs?\b/i.test(name) ? 'Exchange-traded note' : null;
}

/**
 * What each row of a list is, by id, where the name alone does not tell. The SEC's list gives a bank's shares, preference
 * shares and notes one and the same name. Where neither the symbol nor our own list says, we only say it is another one.
 */
export function securityTypes(list: readonly Listed[]): Map<string, string> {
  const main = new Map<string, Listed>();
  const key = (i: Listed) => `${i.country}|${i.name.toLowerCase()}`;
  for (const i of list) {
    const best = main.get(key(i));
    if (fromSymbol(i) === null && (!best || Number(i.coverage) > Number(best.coverage) || (i.coverage === best.coverage && i.symbol.length < best.symbol.length))) main.set(key(i), i);
  }
  return new Map(list.flatMap((i): [string, string][] => {
    const type = fromSymbol(i) ?? (main.get(key(i))?.id === i.id ? null : 'Another security of this company');
    return type ? [[i.id, type]] : [];
  }));
}
