import { z } from 'zod';
import { SMALL_LIST } from './small-list.ts';

const EXCHANGES = ['NSE', 'BSE', 'NASDAQ', 'NYSE', 'AMEX', 'OTC'] as const;
/** A private list file: rows of symbol, name, ISIN or "CIK:" number, series, exchange and country. scripts/build-company-list.mjs writes one. */
const fileSchema = z.object({ rows: z.array(z.tuple([z.string().min(1), z.string().min(1), z.string(), z.string(), z.enum(EXCHANGES), z.enum(['IN', 'US'])])) });

export interface CompanyRow { id: string; exchange: string; symbol: string; name: string; country: 'IN' | 'US'; currency: 'INR' | 'USD'; isin: string | null; cik: string | null; phase: number }
/** Phase 1 (our own top 500 by market value) is set only by rankIndiaTop500, once licensed prices exist. */
const phaseOf = (exchange: string) => (exchange === 'NSE' ? 2 : exchange === 'BSE' ? 3 : 4);
const row = (symbol: string, name: string, exchange: string, country: 'IN' | 'US', isin: string | null, cik: string | null): CompanyRow =>
  ({ id: `${exchange}:${symbol}`, exchange, symbol, name, country, currency: country === 'IN' ? 'INR' : 'USD', isin, cik, phase: phaseOf(exchange) });

export const smallListRows = (): CompanyRow[] => SMALL_LIST.map(([name, symbol, exchange, cik]) => row(symbol, name, exchange, exchange === 'NSE' ? 'IN' : 'US', null, cik ?? null));

export function listFileRows(json: string): CompanyRow[] {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { throw new Error('The company list is not valid JSON.'); }
  const list = fileSchema.safeParse(parsed);
  if (!list.success) throw new Error('The company list does not have the expected columns.');
  // Some BSE rows carry a scrip code in the third column, which is not an ISIN.
  return list.data.rows.map(([symbol, name, code, , exchange, country]) => row(symbol, name, exchange, country, /^IN[A-Z0-9]{10}$/.test(code) ? code : null, code.startsWith('CIK:') ? code.slice(4) : null));
}

/** Where both have a company, the private row wins. */
export const mergeRows = (own: CompanyRow[], more: CompanyRow[]): CompanyRow[] => [...new Map([...own, ...more].map((r) => [r.id, r])).values()];
