import 'server-only';
import { unstable_cache } from 'next/cache';
import type { InstrumentRef, MetricPoint, MetricSeries, StatementLines } from '@/contracts';
import { METRIC_BY_KEY } from '@/contracts';
import { mergerNoteOf } from '@/features/company/basis';
import { checksFor, type Check } from '@/features/company/checks';
import { starterCompanies } from '@/features/company/queries';
import { db } from '@/server/db';
import { log } from '@/server/lib/log';
import { marketService } from '@/server/market';

export interface StoryCompany { instrument: InstrumentRef; metrics: MetricSeries[]; lines: StatementLines[]; mergerNote: string | null; /** Every check that ran, and only when none of them raised a flag. */ calmChecks: Check[] | null }
export interface ScreenCompany { instrument: InstrumentRef; revenue: (number | null)[]; revenueCurrency: string | null; values: Record<string, number | null> }
export interface PlanTeaser { id: string; name: string; quick: number; theses: number }
export interface LandingData {
  stories: StoryCompany[]; screen: ScreenCompany[]; plans: PlanTeaser[];
  coverage: { india: number; us: number };
}

/** In the order they appear. A company we do not hold is left out. */
const STORIES = ['NSE:HDFCBANK', 'NSE:INFY', 'NSE:DRREDDY', 'NASDAQ:AAPL'] as const;
const STORY_KEYS = ['revenue', 'net_income', 'ocf', 'gross_margin', 'operating_margin', 'net_margin', 'casa', 'gross_npa', 'profit_growth_yoy'];
export const SCREEN_KEYS = ['revenue_cagr_5y', 'net_margin', 'roe'] as const;
const YEARS = 8;

const toSeries = (points: readonly MetricPoint[], keys: readonly string[]): MetricSeries[] => keys.flatMap((key) => {
  const history = points.filter((p) => p.key === key);
  return history.length ? [{ definition: METRIC_BY_KEY.get(key)!, history, latest: history[0]! }] : [];
});

async function story(id: string): Promise<StoryCompany | null> {
  const [company, lines] = await Promise.all([marketService.getCompany(id), marketService.getStatementLines(id, { limit: YEARS })]);
  if (!company?.instrument.coverage) return null;
  const { metrics, redFlags, instrument: { entityType, country } } = company;
  const ran = checksFor({ metrics, redFlags, entityType, country }).filter((c) => c.state !== 'unknown');
  const points = metrics.flatMap((m) => m.history.filter((p) => p.periodType === 'ANNUAL').slice(0, YEARS));
  return { instrument: company.instrument, metrics: toSeries(points, STORY_KEYS), lines, mergerNote: mergerNoteOf(company), calmChecks: ran.length >= 3 && company.redFlags.length === 0 ? ran : null };
}
async function screenRow(instrument: InstrumentRef): Promise<ScreenCompany> {
  const points = await marketService.getMetrics(instrument.id, ['revenue', ...SCREEN_KEYS], { periodType: 'ANNUAL', limit: YEARS });
  const of = (k: string) => points.filter((p) => p.key === k);
  return {
    instrument, revenue: of('revenue').map((p) => p.value).reverse(), revenueCurrency: of('revenue')[0]?.currency ?? null, values: Object.fromEntries(SCREEN_KEYS.map((k) => [k, of(k)[0]?.value ?? null])),
  };
}

const load = unstable_cache(async (): Promise<LandingData> => {
  const [stories, rows, plans, counts] = await Promise.all([
    Promise.all(STORIES.map(story)), starterCompanies('IN', 12).then((found) => Promise.all(found.map(screenRow))),
    db.plan.findMany({ where: { active: true }, orderBy: { rank: 'asc' }, select: { id: true, name: true, quickPerMonth: true, thesisLimit: true } }),
    db.instrument.groupBy({ by: ['country'], where: { coverage: true }, _count: true }),
  ]);
  const known = stories.filter((s) => s !== null);
  // Throwing keeps an empty database out of the cache, so the page recovers as soon as figures are loaded.
  if (known.length === 0) throw new Error('No company on the front page has figures');
  const count = (c: string) => counts.find((x) => x.country === c)?._count ?? 0;
  return {
    stories: known, screen: rows,
    plans: plans.map((p) => ({ id: p.id, name: p.name, quick: p.quickPerMonth, theses: p.thesisLimit })), coverage: { india: count('IN'), us: count('US') },
  };
}, ['landing-v5'], { revalidate: 3600 });

const WAIT_MS = 5000;
/** Null when the database is down, empty or slow. The page has a version without figures for that. */
export async function landingData(): Promise<LandingData | null> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([load(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Timed out')), WAIT_MS); })]);
  } catch (e) {
    log.warn('landing.figures_unavailable', { reason: e instanceof Error ? e.message.slice(0, 200) : 'unknown' });
    return null;
  } finally { clearTimeout(timer); }
}
