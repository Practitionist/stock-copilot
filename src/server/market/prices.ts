import 'server-only';
import type { Quote } from '@/contracts';
import type { DataLicence } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { visibleLicences } from '@/server/policy';
import { resolveProvider } from './providers/router';
import { isoDay, toDate } from './statements';

/** The last closing price we are licensed to show. Never described as live. */
export async function getQuote(id: string): Promise<Quote | null> {
  const [bars, instrument] = await Promise.all([lastBars(id), db.instrument.findUnique({ where: { id }, select: { currency: true } })]);
  return instrument ? quoteOf(instrument.currency, bars) : null;
}
export const lastBars = (id: string) => db.priceBar.findMany({ where: { instrumentId: id, licence: { in: visibleLicences() } }, orderBy: { date: 'desc' }, take: 2 });
export function quoteOf(currency: string, [last, previous]: Awaited<ReturnType<typeof lastBars>>): Quote | null {
  if (!last) return null;
  const plain = (b: typeof last) => ({ ...b, close: b.close.toNumber(), adjClose: b.adjClose.toNumber() });
  return toQuote(currency, plain(last), previous && plain(previous));
}
function toQuote(currency: string, last: { date: Date; close: number; adjClose: number; source: string; licence: DataLicence }, previous?: { adjClose: number }): Quote {
  const before = previous?.adjClose ?? 0;
  return { price: last.close, currency, changePct: before > 0 ? (last.adjClose / before - 1) * 100 : null, priceType: 'EOD', provenance: { source: last.source, sourceUrl: null, asOf: isoDay(last.date), licence: last.licence } };
}

/** `getQuote` for many companies: the last two closes of each, in one query. */
export async function getQuotes(instruments: readonly { id: string; currency: string }[]): Promise<Map<string, Quote>> {
  if (instruments.length === 0) return new Map();
  const ids = instruments.map((i) => i.id);
  const bars = await db.$queryRaw<{ instrumentId: string; date: Date; close: number; adjClose: number; source: string; licence: DataLicence }[]>`
    SELECT i.id AS "instrumentId", b.* FROM unnest(${ids}::text[]) AS i (id) CROSS JOIN LATERAL (
      SELECT date, close::float8 AS close, adj_close::float8 AS "adjClose", source, licence::text AS licence FROM price_bars
      WHERE instrument_id = i.id AND licence::text = ANY(${visibleLicences()}::text[]) ORDER BY date DESC LIMIT 2) AS b`;
  return new Map(instruments.flatMap((i): [string, Quote][] => {
    const [last, previous] = bars.filter((b) => b.instrumentId === i.id).sort((a, b) => b.date.getTime() - a.date.getTime());
    return last ? [[i.id, toQuote(i.currency, last, previous)]] : [];
  }));
}

export async function quoteUnavailableReason(id: string): Promise<string> {
  const instrument = await db.instrument.findUnique({ where: { id } });
  if (!instrument) return 'We do not know this company.';
  return noQuoteReason(instrument);
}
export function noQuoteReason(instrument: Parameters<typeof resolveProvider>[1]): string {
  const found = resolveProvider('bars', instrument);
  return found.provider ? 'No closing price has been loaded for this company yet.' : found.reason;
}

export async function getFxRate(pair: 'USDINR'): Promise<{ rate: number; asOf: string } | null> {
  const row = await db.fxRate.findFirst({ where: { pair, licence: { in: visibleLicences() } }, orderBy: { date: 'desc' } });
  return row ? { rate: row.rate.toNumber(), asOf: isoDay(row.date) } : null;
}

/** Closing bars from the last `days` calendar days, oldest first. */
export async function getBars(id: string, days: number) {
  const from = toDate(new Date(Date.now() - Math.min(Math.max(days, 1), 3700) * 86_400_000).toISOString());
  const rows = await db.priceBar.findMany({ where: { instrumentId: id, date: { gte: from }, licence: { in: visibleLicences() } }, orderBy: { date: 'asc' } });
  return rows.map((b) => ({ date: isoDay(b.date), open: b.open.toNumber(), high: b.high.toNumber(), low: b.low.toNumber(), close: b.close.toNumber(), volume: Number(b.volume) }));
}
