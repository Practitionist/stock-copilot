import 'server-only';
import { parse } from 'node-html-parser';
import { env } from '@/server/env';
import { db } from '@/server/db';
import { toDate } from './statements';

/**
 * USD to INR from the US Federal Reserve's H.10 release: noon buying rates in New York. Its website says the
 * information is in the public domain and asks to be cited as the source (federalreserve.gov/disclaimer.htm).
 * New rates are published weekly, so a rate can be up to about ten days old; the date is always shown.
 */
const URL_USDINR = 'https://www.federalreserve.gov/releases/h10/hist/dat00_in.htm';
export const FX_SOURCE = 'Board of Governors of the Federal Reserve System, H.10';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** Rows look like "18-DEC-26 | 92.3100". Holidays carry "ND" and are left out. */
export function parseH10(html: string): { date: string; rate: number }[] {
  const root = parse(html);
  if (!/Indian Rupee/i.test(root.querySelector('table')?.getAttribute('title') ?? '')) throw new Error('The Federal Reserve page is not the Indian rupee table');
  return root.querySelectorAll('table tr').flatMap((row) => {
    const m = /^(\d{1,2})-([A-Z]{3})-(\d{2})$/.exec(row.querySelector('th')?.text.trim() ?? '');
    const text = row.querySelector('td')?.text.trim() ?? '';
    const month = m ? MONTHS.indexOf(m[2]) : -1;
    if (!m || month < 0 || !/^\d+\.\d+$/.test(text)) return [];
    const rate = Number(text);
    // The table is INR per USD. Anything far outside the plausible range means the page changed.
    if (rate < 20 || rate > 500) throw new Error('The Federal Reserve rate is outside the expected range');
    return [{ date: `20${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`, rate }];
  });
}

export async function refreshFxRates(): Promise<{ stored: number; newest: string | null }> {
  const res = await fetch(URL_USDINR, { headers: { 'user-agent': env().SEC_USER_AGENT }, redirect: 'error', signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Federal Reserve request failed with status ${res.status}`);
  const rates = parseH10(await res.text()).slice(-400);
  if (rates.length === 0) throw new Error('No rates found on the Federal Reserve page');
  const { count } = await db.fxRate.createMany({ data: rates.map((r) => ({ pair: 'USDINR', date: toDate(r.date), rate: r.rate, source: FX_SOURCE, licence: 'PUBLIC' as const })), skipDuplicates: true });
  return { stored: count, newest: rates.at(-1)!.date };
}
