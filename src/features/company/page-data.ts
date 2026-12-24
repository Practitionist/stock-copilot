import 'server-only';
import { unstable_cache } from 'next/cache';
import type { InstrumentRef, MetricPoint } from '@/contracts';
import { db } from '@/server/db';
import { loadCompany, marketService, type CompanyPage } from '@/server/market';
import { getLatestAnnual } from '@/server/market/metrics';
import { visibleLicences } from '@/server/policy';
import { instrumentSelect, KEEP_SECONDS, starterCompanies, toInstrument, type ListedCompany } from './queries';

/** Percentages only: amounts in different currencies cannot share a bar. */
export const PEER_MEASURES = { GENERAL: ['revenue_cagr_5y', 'operating_margin', 'roce', 'net_margin'], LENDER: ['revenue_cagr_5y', 'net_margin', 'roe', 'roa'] } as const;
export interface PeerRow { instrument: InstrumentRef; points: Record<string, MetricPoint | null> }
export interface PeerSet { rows: PeerRow[]; keys: readonly string[]; /** The nearest companies are in another country, so rules and markets differ. */ abroad: boolean }

/**
 * The company first, then its peers: same industry, then same sector, at home; abroad only when there is none at home.
 * Works from the company's own row, so it can run beside the rest of the page instead of after it. Two trips, however many peers.
 */
export async function peerSet(me: ListedCompany): Promise<PeerSet> {
  const lender = me.entityType === 'BANK' || me.entityType === 'NBFC';
  const keys = PEER_MEASURES[lender ? 'LENDER' : 'GENERAL'];
  const found = me.sector ? await db.instrument.findMany({ where: { coverage: true, sector: me.sector, entityType: me.entityType, id: { not: me.id } }, select: { ...instrumentSelect, industry: true }, orderBy: [{ phase: 'asc' }, { name: 'asc' }], take: 40 }) : [];
  const home = found.filter((f) => f.country === me.country);
  const near = [...home.filter((f) => f.industry === me.industry), ...home.filter((f) => f.industry !== me.industry)].slice(0, 5);
  const all = [me, ...(near.length ? near : found.slice(0, 3)).map(toInstrument)];
  const points = await getLatestAnnual(all, [...keys]);
  const row = (instrument: InstrumentRef): PeerRow => ({ instrument, points: Object.fromEntries(keys.map((k) => [k, points.get(instrument.id)?.find((p) => p.key === k) ?? null])) });
  return { rows: all.map(row), keys, abroad: found.length > 0 && near.length === 0 };
}

export interface CompanyFigures extends CompanyPage { peers: PeerSet; bars: Awaited<ReturnType<typeof marketService.getBars>> }
async function figuresOf(me: ListedCompany): Promise<CompanyFigures> {
  const [page, peers, bars] = await Promise.all([loadCompany(me.id, me), peerSet(me), marketService.getBars(me.id, 365)]);
  if (!page) throw new Error('A listed company has no row');
  const { company } = page;
  // Promoters are an Indian concept. A US company cannot be missing a figure it is never asked for.
  const metrics = me.country === 'US' ? company.metrics.filter((m) => !m.definition.key.startsWith('promoter_')) : company.metrics;
  return { ...page, company: { ...company, metrics }, peers, bars };
}
/**
 * Public figures only, the same for every reader. The licences are part of the key, so switching one off shows at once.
 * A failure throws and is never kept, and neither is a company without figures, so that they show as soon as they are loaded.
 */
export const companyFigures = (me: ListedCompany): Promise<CompanyFigures> => (me.coverage ? unstable_cache(() => figuresOf(me), ['company-figures-v1', me.id, ...visibleLicences()], { revalidate: KEEP_SECONDS })() : figuresOf(me));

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
