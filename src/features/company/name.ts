import type { InstrumentRef } from '../../contracts/company.ts';

/** Names no rule could shorten well. */
const KNOWN: Readonly<Record<string, string>> = { 'NSE:DRREDDY': 'Dr. Reddy’s', 'NSE:TCS': 'TCS', 'NASDAQ:AMZN': 'Amazon', 'NASDAQ:COST': 'Costco', 'NYSE:KO': 'Coca-Cola', 'NYSE:JPM': 'JPMorgan', 'NASDAQ:GOOGL': 'Alphabet' };
const LEGAL = /[\s,]+(?:&\s*Co|Limited|Ltd|Incorporated|Inc|Corporation|Corp|Company|Co|PLC|N\.?V|S\.?A)\.?$/i;
/** "Infosys Limited" to "Infosys". For titles and chart labels; the page heading keeps the full name. */
export function shortName({ id, name }: Pick<InstrumentRef, 'id' | 'name'>): string {
  if (KNOWN[id]) return KNOWN[id];
  const short = name.replace(LEGAL, '').trim();
  return short || name;
}
