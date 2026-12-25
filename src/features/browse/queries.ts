import 'server-only';
import { unstable_cache } from 'next/cache';
import type { InstrumentRef } from '@/contracts';
import { coverageCounts, instrumentSelect, toInstrument, BROWSE_PAGE } from '@/features/company/queries';
import { db } from '@/server/db';
import { log } from '@/server/lib/log';
import { marketService } from '@/server/market';
import { visibleLicences } from '@/server/policy';
import { annualTrend, figuresFrom, type Trend, type View } from './view';

export interface Figures {
  revenue: Trend; netIncome: Trend; currency: 'INR' | 'USD' | null; periodEnd: string; source: string; sourceUrl: string | null;
  margin: number | null; marginReason: string | null; growth: number | null; growthReason: string | null;
}
export type Company = InstrumentRef & { figures: Figures | null };
export interface Browse { rows: Company[]; total: number; counts: Awaited<ReturnType<typeof coverageCounts>> | null; failed: boolean }

async function figuresOf(id: string): Promise<Figures | null> {
  const [lines, points] = await Promise.all([
    marketService.getStatementLines(id, { periodType: 'ANNUAL', limit: 8 }),
    marketService.getMetrics(id, ['net_margin', 'revenue_growth_yoy'], { periodType: 'ANNUAL', limit: 1 }),
  ]);
  const newest = lines[0];
  if (!newest) return null;
  const years = lines.map((l) => ({ periodEnd: l.periodEnd, currency: l.currency, revenue: l.values.revenue, netIncome: l.values.netIncome, breaks: l.breaks }));
  // A metric from an older year must not sit under the newest year's label.
  const at = (key: string) => points.find((p) => p.key === key && p.periodEnd === newest.periodEnd);
  const margin = at('net_margin'), growth = at('revenue_growth_yoy');
  return {
    revenue: annualTrend(years, 'revenue'), netIncome: annualTrend(years, 'netIncome'),
    currency: newest.currency === 'INR' || newest.currency === 'USD' ? newest.currency : null,
    periodEnd: newest.periodEnd, source: figuresFrom(newest.provenance.source), sourceUrl: newest.provenance.sourceUrl ?? null,
    margin: margin?.value ?? null, marginReason: margin?.reason ?? null, growth: growth?.value ?? null, growthReason: growth?.reason ?? null,
  };
}

/** The few figures of one row, kept because the full list and every search show the covered companies first. None yet is not kept. */
const keptFigures = (id: string): Promise<Figures | null> => unstable_cache(async () => { const f = await figuresOf(id); if (!f) throw new Error(NONE); return f; }, ['browse-figures-v1', id, ...visibleLicences()], { revalidate: 600 })().catch((e: unknown) => { if (e instanceof Error && e.message === NONE) return null; throw e; });
const NONE = 'No accounts yet';

/** One company's figures failing to load leaves its row without them, not the page without rows. */
const withFigures = (rows: InstrumentRef[]): Promise<Company[]> => Promise.all(rows.map(async (i) => ({
  ...i,
  figures: i.coverage ? await keptFigures(i.id).catch((error: unknown) => { log.error('browse.figures_failed', { instrument: i.id, error: String(error) }); return null; }) : null,
})));

async function find(view: View): Promise<{ rows: InstrumentRef[]; total: number }> {
  if (view.q) {
    const found = await marketService.searchInstruments(view.q, { country: view.market ?? undefined, limit: 30 });
    const rows = view.banks ? found.filter((i) => i.entityType === 'BANK') : found;
    return { rows, total: rows.length };
  }
  const where = { ...(view.market ? { country: view.market } : {}), ...(view.banks ? { entityType: 'BANK' as const } : {}), ...(view.withData ? { coverage: true } : {}) };
  const [rows, total] = await Promise.all([
    db.instrument.findMany({
      where, select: instrumentSelect, take: BROWSE_PAGE, skip: (view.page - 1) * BROWSE_PAGE,
      // Companies with figures read as an index by sector; the full list is alphabetical.
      orderBy: view.withData ? [{ sector: 'asc' }, { name: 'asc' }, { id: 'asc' }] : [{ coverage: 'desc' }, { name: 'asc' }, { id: 'asc' }],
    }),
    db.instrument.count({ where }),
  ]);
  return { rows: rows.map(toInstrument), total };
}

/** The covered list is the same for every reader. Any failure throws, so a list with holes in it is never kept. */
const covered = unstable_cache(async (view: View) => {
  const [found, counts] = await Promise.all([find(view), coverageCounts()]);
  if (found.total === 0) throw new Error('Nothing to keep');
  return { rows: await Promise.all(found.rows.map(async (i): Promise<Company> => ({ ...i, figures: await figuresOf(i.id) }))), total: found.total, counts };
}, ['browse-v1'], { revalidate: 600 });

export async function browse(view: View): Promise<Browse> {
  if (view.withData && !view.q) {
    const kept = await covered(view).catch(() => null);
    if (kept) return { ...kept, failed: false };
  }
  try {
    const [found, counts] = await Promise.all([find(view), coverageCounts()]);
    // The long alphabetical list stays plain: it is for finding a name, and most of it has nothing to draw.
    const rows = view.withData || view.q ? await withFigures(found.rows) : found.rows.map((i) => ({ ...i, figures: null }));
    return { rows, total: found.total, counts, failed: false };
  } catch (error) {
    log.error('browse.failed', { error: String(error) });
    return { rows: [], total: 0, counts: null, failed: true };
  }
}
