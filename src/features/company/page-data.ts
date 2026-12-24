import 'server-only';
import type { InstrumentRef, MetricPoint } from '@/contracts';
import { db } from '@/server/db';
import { marketService } from '@/server/market';
import { instrumentSelect, starterCompanies, toInstrument } from './queries';

/** Percentages only: amounts in different currencies cannot share a bar. */
export const PEER_MEASURES = { GENERAL: ['revenue_cagr_5y', 'operating_margin', 'roce', 'net_margin'], LENDER: ['revenue_cagr_5y', 'net_margin', 'roe', 'roa'] } as const;
export interface PeerRow { instrument: InstrumentRef; points: Record<string, MetricPoint | null> }
export interface PeerSet { rows: PeerRow[]; keys: readonly string[]; /** The nearest companies are in another country, so rules and markets differ. */ abroad: boolean }

/**
 * The company first, then its peers: same industry, then same sector, at home; abroad only when there is none at home.
 * Works from the company's own row, so it can run beside the rest of the page instead of after it.
 */
export async function peerSet(me: InstrumentRef & { industry: string | null }): Promise<PeerSet> {
  const lender = me.entityType === 'BANK' || me.entityType === 'NBFC';
  const keys = PEER_MEASURES[lender ? 'LENDER' : 'GENERAL'];
  const measures = (i: InstrumentRef) => marketService.getMetrics(i.id, [...keys], { periodType: 'ANNUAL', limit: 1 });
  const row = (instrument: InstrumentRef, points: MetricPoint[]): PeerRow => ({ instrument, points: Object.fromEntries(keys.map((k) => [k, points.find((p) => p.key === k) ?? null])) });
  const [own, others] = await Promise.all([measures(me), (async () => {
    if (!me.sector) return { rows: [] as PeerRow[], abroad: false };
    const found = await db.instrument.findMany({ where: { coverage: true, sector: me.sector, entityType: me.entityType, id: { not: me.id } }, select: { ...instrumentSelect, industry: true }, orderBy: [{ phase: 'asc' }, { name: 'asc' }], take: 40 });
    const home = found.filter((f) => f.country === me.country);
    const near = [...home.filter((f) => f.industry === me.industry), ...home.filter((f) => f.industry !== me.industry)].slice(0, 5);
    const chosen = (near.length ? near : found.slice(0, 3)).map(toInstrument);
    return { abroad: near.length === 0, rows: await Promise.all(chosen.map(async (i) => row(i, await measures(i)))) };
  })()]);
  return { rows: [row(me, own), ...others.rows], keys, abroad: others.abroad };
}

export interface Explore { instrument: InstrumentRef; revenue: { value: number | null; currency: string | null; history: (number | null)[] } | null; growth: number | null }
/** Companies with figures to suggest on a page that has none, from the same country first. */
export async function exploreSet(market: 'IN' | 'US', take = 4): Promise<Explore[]> {
  const refs = await starterCompanies(market, take);
  return Promise.all(refs.map(async (instrument) => {
    const points = await marketService.getMetrics(instrument.id, ['revenue', 'revenue_growth_yoy'], { periodType: 'ANNUAL', limit: 8 });
    const revenue = points.filter((p) => p.key === 'revenue');
    return { instrument, revenue: revenue[0] ? { value: revenue[0].value, currency: revenue[0].currency, history: revenue.map((p) => p.value).reverse() } : null, growth: points.find((p) => p.key === 'revenue_growth_yoy')?.value ?? null };
  }));
}
