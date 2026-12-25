import 'server-only';
import { unstable_cache } from 'next/cache';
import type { InstrumentRef, MetricPoint } from '@/contracts';
import { db } from '@/server/db';
import { marketService, type CompanyPage } from '@/server/market';
import { companyPage, KEEP_SECONDS } from '@/server/market/kept';
import { getLatestAnnual } from '@/server/market/metrics';
import { visibleLicences } from '@/server/policy';
import { instrumentSelect, starterCompanies, toInstrument, type ListedCompany } from './queries';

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
/** The rest of a company page. Kept like the company itself, and apart from it because other screens need only the company. */
const besideOf = async (me: ListedCompany) => { const [peers, bars] = await Promise.all([peerSet(me), marketService.getBars(me.id, 365)]); return { peers, bars }; };
const beside = (me: ListedCompany) => (me.coverage ? unstable_cache(() => besideOf(me), ['company-beside-v1', me.id, ...visibleLicences()], { revalidate: KEEP_SECONDS })() : besideOf(me));

/** Public figures only, the same for every reader. */
export async function companyFigures(me: ListedCompany): Promise<CompanyFigures> {
  const [page, rest] = await Promise.all([companyPage(me.id, me), beside(me)]);
  if (!page) throw new Error('A listed company has no row');
  const { company } = page;
  // Promoters are an Indian concept. A US company cannot be missing a figure it is never asked for.
  const metrics = me.country === 'US' ? company.metrics.filter((m) => !m.definition.key.startsWith('promoter_')) : company.metrics;
  return { ...page, company: { ...company, metrics }, ...rest };
}

export interface Explore { instrument: InstrumentRef; revenue: { value: number | null; currency: string | null; history: (number | null)[] } | null; growth: number | null }
/** Companies with figures to suggest on a page that has none, from the same country first. The same for thousands of pages, so it is kept. */
export async function exploreSet(market: 'IN' | 'US', take = 4): Promise<Explore[]> {
  try {
    return await unstable_cache(async () => {
      const refs = await starterCompanies(market, take);
      if (!refs.length) throw new Error(NOTHING);
      return Promise.all(refs.map(async (instrument): Promise<Explore> => {
        const points = await marketService.getMetrics(instrument.id, ['revenue', 'revenue_growth_yoy'], { periodType: 'ANNUAL', limit: 8 });
        const revenue = points.filter((p) => p.key === 'revenue');
        return { instrument, revenue: revenue[0] ? { value: revenue[0].value, currency: revenue[0].currency, history: revenue.map((p) => p.value).reverse() } : null, growth: points.find((p) => p.key === 'revenue_growth_yoy')?.value ?? null };
      }));
    }, ['explore-v1', market, String(take), ...visibleLicences()], { revalidate: KEEP_SECONDS })();
  } catch (e) { if (e instanceof Error && e.message === NOTHING) return []; throw e; }
}
const NOTHING = 'No company has figures yet';
