import 'server-only';
import { unstable_cache } from 'next/cache';
import { withoutDatabase } from '@/lib/database-url';
import { db } from '@/server/db';
import { log } from '@/server/lib/log';
import { financeEngine } from '@/server/finance';
import { marketService } from '@/server/market';
import { instrumentSelect, toInstrument } from '@/features/company/queries';
import { buildExample, LENDER_SPECS, SPECS, type Example, type ExampleCompany, type Spec } from './examples';

/** Familiar names first, so the examples read well; any other covered company can stand in. */
const PREFERRED = ['NSE:INFY', 'NSE:WIPRO', 'NSE:HDFCBANK', 'NSE:DRREDDY', 'NASDAQ:AAPL', 'NYSE:JPM'];
const MOST_TRIED = 12;

async function load(id: string): Promise<ExampleCompany | null> {
  const row = await db.instrument.findUnique({ where: { id }, select: instrumentSelect });
  if (!row) return null;
  const i = toInstrument(row);
  const [lines, metrics] = await Promise.all([
    marketService.getStatementLines(id, { periodType: 'ANNUAL', limit: 2 }),
    marketService.getMetrics(id, [...SPECS, ...LENDER_SPECS].map((s) => s.key), { periodType: 'ANNUAL', limit: 1 }),
  ]);
  // A ratio that the bank printed itself was not worked out by our formula, so for those the formula is run on the amounts shown.
  const printed = new Set(metrics.filter((m) => m.stated).map((m) => m.key));
  const ours = printed.size ? financeEngine.computeMetrics({ entityType: i.entityType, annual: lines.map((l) => ({ id: l.periodEnd, basis: 'CONSOLIDATED', periodType: 'ANNUAL', periodEnd: l.periodEnd.slice(0, 10), currency: l.currency, items: l.values })), quarterly: [], price: null, shareholding: [] }).filter((m) => printed.has(m.key) && m.status === 'OK') : [];
  return {
    name: i.name, href: `/companies/${encodeURIComponent(i.exchange)}/${encodeURIComponent(i.symbol)}`, metrics: [...metrics.filter((m) => !m.stated), ...ours],
    lines: lines.map((l) => ({ periodEnd: l.periodEnd, currency: l.currency, values: l.values, source: l.provenance.source, sourceUrl: l.provenance.sourceUrl ?? null })),
  };
}

export interface Examples { general: (Example | null)[]; lender: (Example | null)[]; covered: { IN: number; US: number } | null }

/** The same for every reader. The familiar companies are read together; others only when a formula still has no example. */
const loadCompanies = unstable_cache(async (): Promise<{ companies: ExampleCompany[]; covered: { IN: number; US: number } }> => {
  const [first, covered, others] = await Promise.all([
    Promise.all(PREFERRED.map(load)),
    db.instrument.groupBy({ by: ['country'], where: { coverage: true, statements: { some: {} } }, _count: true }),
    db.instrument.findMany({ where: { coverage: true, statements: { some: {} }, id: { notIn: PREFERRED } }, select: { id: true }, orderBy: [{ phase: 'asc' }, { name: 'asc' }], take: MOST_TRIED - PREFERRED.length }),
  ]);
  const companies = first.filter((c) => c !== null);
  const wanted: readonly Spec[] = [...SPECS, ...LENDER_SPECS];
  // Stop as soon as every formula has its example.
  for (const { id } of others) {
    if (wanted.every((s) => buildExample(s, companies))) break;
    const next = await load(id);
    if (next) companies.push(next);
  }
  // Throwing keeps an empty database out of the cache, so the page recovers as soon as figures are loaded.
  if (companies.every((c) => c.lines.length === 0)) throw new Error('No company has figures');
  const count = (country: string) => covered.find((c) => c.country === country)?._count ?? 0;
  return { companies, covered: { IN: count('IN'), US: count('US') } };
}, ['methodology-v2'], { revalidate: 600 });

const NONE: Examples = { general: SPECS.map(() => null), lender: LENDER_SPECS.map(() => null), covered: null };

export async function loadExamples(): Promise<Examples> {
  if (withoutDatabase()) return NONE;
  try {
    const { companies, covered } = await loadCompanies();
    return { general: SPECS.map((s) => buildExample(s, companies)), lender: LENDER_SPECS.map((s) => buildExample(s, companies)), covered };
  } catch (error) {
    log.error('methodology.examples_failed', { error: String(error) });
    return NONE;
  }
}
