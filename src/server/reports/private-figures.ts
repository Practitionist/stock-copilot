import 'server-only';
import type { EntityKind, InstrumentRef, LineItem, MetricPoint, Provenance, RedFlag, StatementItems, StatementLines } from '@/contracts';
import { METRIC_BY_KEY } from '@/contracts';
import type { Instrument, Prisma, ReportStatement } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { financeEngine } from '@/server/finance';
import { pointOf } from '@/server/market/metrics';
import { toLines } from '@/server/market/statement-lines';
import { isoDay, parseItems, toDate } from '@/server/market/statements';
import { looksLikeOrder, safeLabel } from '@/server/ai/evidence/untrusted';
import { withCautions, type YearBreak } from '@/server/finance/comparable';
import { formatPeriod } from '@/lib/format';
import { WITHOUT_ACCOUNTS } from './held';
import { yearLabel } from './names';
import { reportSource } from './source';

/** One company's accounts as its viewer sees them from their own confirmed reports. Never stored, cached or shared. */
export interface OwnFigures { instrumentId: string; entityType: EntityKind; currency: 'INR' | 'USD'; points: MetricPoint[]; lines: StatementLines[]; flags: RedFlag[]; filingIds: string[]; /** Since when the accounts hold another business, for what works out growth itself. */ mergers: { on: string; name: string }[]; /** Years that are not like the ones before them. */ breaks: YearBreak[] }

type Row = ReportStatement & { filing: { id: string; instrumentId: string | null; instrument: Pick<Instrument, 'country'> | null } };

/**
 * The only way to confirmed figures. The owner is part of the query itself, and without a viewer nothing is asked for at
 * all. A company we hold accounts for from a public or licensed source keeps those. A bank of which
 * we hold only a few ratios it printed has no accounts yet.
 */
async function confirmedRows(viewerId: string, where: Prisma.FilingWhereInput): Promise<Row[]> {
  return db.reportStatement.findMany({
    where: { filing: { AND: [where, { ownerUserId: viewerId, licence: 'USER', instrument: WITHOUT_ACCOUNTS }] } },
    include: { filing: { select: { id: true, instrumentId: true, instrument: { select: { country: true } } } } }, orderBy: [{ reportEnd: 'desc' }, { confirmedAt: 'desc' }],
  });
}

export async function ownFigures(viewerId: string | null, instrumentIds?: readonly string[]): Promise<Map<string, OwnFigures>> {
  if (!viewerId || instrumentIds?.length === 0) return new Map();
  const rows = await confirmedRows(viewerId, instrumentIds ? { instrumentId: { in: [...new Set(instrumentIds)] } } : {});
  return new Map([...Map.groupBy(rows, (r) => r.filing.instrumentId!)].map(([id, own]) => [id, figuresOf(id, own)]));
}

function figuresOf(instrumentId: string, rows: Row[]): OwnFigures {
  // The rules of every other company: group accounts when there are any, and the newest report for a year in two of them.
  const basis = rows.some((r) => r.basis === 'CONSOLIDATED') ? 'CONSOLIDATED' : 'STANDALONE';
  const years = [...new Map(rows.filter((r) => r.basis === basis).toReversed().map((r) => [isoDay(r.periodEnd), r])).values()].sort((a, b) => a.periodEnd.getTime() - b.periodEnd.getTime());
  const newest = years.at(-1)!;
  const [entityType, currency] = [newest.entityType, newest.currency === 'USD' ? 'USD' as const : 'INR' as const];
  const { breaks, mergers, changed } = comparable(years, rows.filter((r) => r.basis === basis));
  const byId = new Map(years.map((y) => [y.id, y]));
  const provenance = (used: readonly Row[], asOf: string): Provenance => ({ source: reportSource((used.length ? used : [newest]).map((r) => r.filingId)), sourceUrl: null, asOf, licence: 'USER' });
  const computed = financeEngine.computeMetrics({ entityType, annual: years.map((y) => ({ id: y.id, basis, periodType: 'ANNUAL', periodEnd: isoDay(y.periodEnd), currency: y.currency, items: parseItems(y.items) })), quarterly: [], price: null, shareholding: [] });
  return {
    instrumentId, entityType, currency, filingIds: [...new Set(rows.map((r) => r.filingId))],
    mergers, breaks, points: withCautions(computed.filter((m) => METRIC_BY_KEY.has(m.key)).map((m) => pointOf(
      { key: m.key, periodType: m.periodType, periodEnd: toDate(m.periodEnd), value: m.status === 'OK' ? m.value : null, status: m.status, missing: m.missing, formulaVersion: m.formulaVersion },
      { entityType, country: newest.filing.instrument?.country ?? 'IN' }, { ...provenance(m.inputs.statementIds.flatMap((id) => byId.get(id) ?? []), m.periodEnd), currency },
    )), breaks).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd) || a.key.localeCompare(b.key)),
    lines: years.toReversed().map((y) => ({ periodType: 'ANNUAL', periodEnd: isoDay(y.periodEnd), fiscalLabel: yearLabel(isoDay(y.periodEnd)), currency, ...toLines(parseItems(y.items)), breaks: changed.get(y.id) ?? [], provenance: provenance([y], isoDay(y.periodEnd)) })),
    flags: financeEngine.detectRedFlags(computed, entityType),
  };
}

/** A label comes from the document, so it is shown as words and never as an order. */
const inWords = (label = '') => (label && !looksLikeOrder(label) ? ` (“${safeLabel(label, 80)}” in your report)` : '');
const HALF_YEAR_MS = 183 * 86_400_000;
/** Where the years in a row stop being like each other: what a report says of a year, and what a newer report changed in it. */
function comparable(years: readonly Row[], all: readonly Row[]): { breaks: YearBreak[]; mergers: OwnFigures['mergers']; changed: Map<string, LineItem[]> } {
  const breaks: YearBreak[] = [], mergers: OwnFigures['mergers'] = [], changed = new Map<string, LineItem[]>();
  const says = (r: Row, rule: string) => (Array.isArray(r.integrity) ? r.integrity as { rule?: string; detail?: string }[] : []).find((x) => x?.rule === rule);
  years.forEach((y, i) => {
    const end = isoDay(y.periodEnd), year = `the year to ${formatPeriod(end)}`, same = all.filter((r) => r.periodEnd.getTime() === y.periodEnd.getTime());
    for (const [rule, what, name] of [['merger', 'another business was merged into the company', 'the merger'], ['demerger', 'the company split off a part of its business', 'the split']] as const) {
      const found = same.map((r) => says(r, rule)).find(Boolean);
      if (!found) continue;
      breaks.push({ end, text: `Not like for like: in ${year} ${what}${inWords(found.detail)}. Growth into or out of that year may not be all its own.`, items: null, partYear: true });
      // The report gives no day. The middle of the year makes sure that no growth is measured from a part of it.
      mergers.push({ on: new Date(y.periodEnd.getTime() - HALF_YEAR_MS).toISOString().slice(0, 10), name: `${name} in ${year}` });
    }
    const before = years[i - 1];
    if (!before || before.filingId === y.filingId) return;
    // The year before comes from an older report. If that report gave this year too, and differently, the two years are not on one footing.
    const older = same.find((r) => r.filingId === before.filingId), mine = parseItems(y.items), theirs = older ? parseItems(older.items) : null;
    const reported = (Object.keys(mine) as LineItem[]).filter((k) => k !== 'eps' && typeof mine[k] === 'number');
    const items = theirs ? reported.filter((k) => typeof theirs[k] === 'number' && Math.abs(mine[k]! - theirs[k]) > Math.abs(theirs[k]) * 0.005) : says(y, 'restated') ? reported : [];
    if (!items.length) return;
    changed.set(y.id, items);
    breaks.push({ end, text: `Not like for like: ${theirs ? `a newer report gives other figures for ${year}` : `your report marks ${year} as restated`}. The years before it are from an older report and were not changed.`, items, partYear: false });
  });
  return { breaks, mergers, changed };
}

/** A company as its viewer sees it: with accounts, and of the kind their report says it is. */
export const withOwn = <T extends Pick<InstrumentRef, 'id' | 'coverage' | 'entityType'>>(company: T, own: ReadonlyMap<string, OwnFigures>): T => { const o = own.get(company.id); return o ? { ...company, coverage: true, entityType: o.entityType } : company; };

/** Years this person confirmed from their other reports of the same company, to compare a new one with. */
export async function otherReports(viewerId: string, instrumentId: string, exceptFilingId: string): Promise<{ title: string; basis: 'CONSOLIDATED' | 'STANDALONE'; end: string; items: StatementItems }[]> {
  const rows = await db.reportStatement.findMany({ where: { filing: { ownerUserId: viewerId, instrumentId, id: { not: exceptFilingId } } }, include: { filing: { select: { title: true } } }, orderBy: { reportEnd: 'desc' }, take: 60 });
  return rows.map((r) => ({ title: r.filing.title, basis: r.basis, end: isoDay(r.periodEnd), items: parseItems(r.items) }));
}
export type StoredPlaces = Partial<Record<LineItem, { text: string; sign: 1 | -1; typed: boolean; places: { page: number; box: number[] }[] }[]>>;
