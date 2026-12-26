import { pointsBetween, sharedYear } from '@/server/finance/change';
import 'server-only';
import { buildFlow, flowInput } from '@/components/charts/geometry/flow';
import {
  BOARD_LIMITS, METRIC_BY_KEY, screenQuerySchema, type BoardBlock, type BoardCompany, type BoardPassage, type Citation, type CompareCell, type MetricPoint, type MetricSeries, type RedFlag, type ResolvedBlock, type ResolvedBoard, type StatementLines,
} from '@/contracts';
import { gapNotes, GENERAL_STATEMENTS, LENDER_STATEMENTS, rowsFor } from '@/features/company/statement-rows';
import { headingOf } from '@/lib/board/describe';
import { applies, companiesOf, list, type Companies } from '@/lib/board/rules';
import { formatPeriod } from '@/lib/format';
import { contextOf } from '@/server/ai/evidence/sentences';
import { sanitiseDocument } from '@/server/ai/evidence/untrusted';
import { db } from '@/server/db';
import { visibleFiling } from '@/server/filings/list';
import { AppError } from '@/server/lib/errors';
import { fromMetrics } from '@/components/charts/from-metrics';
import { cautionsAmong, cautionsOfYears, mergerBreaks } from '@/server/finance/comparable';
import { projectScenario } from '@/server/finance/scenario';
import { log } from '@/server/lib/log';
import { indianFiler, mergersOf } from '@/server/market/providers/sec/india';
import { marketService } from '@/server/market';
import type { SharedMarket } from '@/server/market/kept';
import { newerFiled, newerNotes, type Unread } from '@/server/market/filed';
import { latestPeriods } from '@/server/market/metrics';
import type { OwnFigures } from '@/server/reports/private-figures';
import { reportsBehind } from '@/server/reports/source';
import { viewerMarket } from '@/server/reports/viewer-market';
import { columnsFor, PLAIN_LOOK } from '@/features/screener/look';
import { boardCompanies } from './companies';
import { currencyNote, lineUp, type Entry } from './line-up';
import { mergedBetween, statedNotes, unlikeOthers } from './stated';
import type { BoardRecord } from './store';

type PassageCitation = Extract<Citation, { type: 'passage' }>;
type Of<T extends BoardBlock['type']> = Extract<BoardBlock, { type: T }>;
type Filled = Pick<ResolvedBlock, 'data' | 'reason'> & { notes?: (string | null)[]; cautions?: string[] };

/** Three years back for growth, a year more for lenders, and room for a gap. */
const SCENARIO_HISTORY = 6;
/** Lines behind the results of a what-if: revenue, operating and net profit, and free cash flow. */
const SCENARIO_ROWS = ['revenue', 'ebit', 'netIncome', 'freeCashFlow'];
const NO_ACCOUNTS = 'We do not have the accounts of this company yet.';
const KIND = { GENERAL: 'this kind of company', BANK: 'banks', NBFC: 'lenders', INSURER: 'insurers' } as const;

/** The text a quote's positions belong to: the stored chunk after the same cleaning the copilot reads it with. */
export const passageText = (raw: string): string => sanitiseDocument(raw).text;

async function loadPassages(passages: readonly BoardPassage[], viewerId: string | null): Promise<Map<string, PassageCitation>> {
  if (passages.length === 0) return new Map();
  const rows = await db.documentChunk.findMany({ where: { id: { in: passages.map((p) => p.chunkId) }, filing: visibleFiling(viewerId) }, include: { filing: true } });
  const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
  return new Map(passages.flatMap((p, i): [string, PassageCitation][] => {
    const row = rows.find((r) => r.id === p.chunkId);
    const text = row && passageText(row.text);
    // Another length means another text, and the positions would point at other words.
    if (!row || !text || text.length !== p.of || p.from >= p.to || p.to > p.of) return [];
    const quote = text.slice(p.from, p.to), context = contextOf(text, [p]);
    const { filing } = row;
    return [[passageKey(p), { type: 'passage', id: `p${i + 1}`, filingId: filing.id, filingTitle: filing.title, page: row.page, section: row.section, quote, ...(context !== quote ? { context } : {}), provenance: { source: filing.source, sourceUrl: filing.sourceUrl, asOf: day(filing.filedAt) ?? day(filing.periodEnd) ?? 'unknown', licence: filing.licence } }]];
  }));
}
const passageKey = (p: BoardPassage) => `${p.chunkId}:${p.from}:${p.to}`;

/**
 * Fills every block from the database, all at once. Nothing on a board is trusted to be a figure: values, periods,
 * currencies and sources are read here, and documents and figures from a person's own report only when this person may
 * see them. Null is a stranger, who sees neither.
 */
export async function resolveBoard(record: BoardRecord, viewerId: string | null, shared?: SharedMarket): Promise<ResolvedBoard> {
  const { board } = record;
  const { blocks, span } = board;
  const of = <T extends BoardBlock['type']>(...types: T[]) => blocks.filter((b): b is Of<T> => (types as string[]).includes(b.type));
  const measured = of('tiles', 'chart', 'compare');
  const keys = [...new Set(measured.flatMap((b) => b.metricKeys))];
  const lineIds = [...new Set(of('statements', 'moneyFlow').map((b) => b.companyId))];
  const whatIfs = of('scenario');
  const yearIds = [...new Set(whatIfs.map((b) => b.companyId))];
  const flagIds = [...new Set(of('redFlags').flatMap((b) => companiesOf(b, board)))];
  const passages = of('quotes').flatMap((b) => b.passages);
  const cited = [...new Set(of('note').flatMap((b) => b.citations.flatMap((c) => (c.type === 'passage' ? [c.filingId] : reportsBehind(c.provenance.source)))))];
  const market = viewerMarket(viewerId, board.companyIds, shared);
  const yearly = measured.some((b) => b.type === 'tiles' || (b.type === 'chart' && b.kind === 'rank') || (b.type === 'compare' && b.over === 'latest'));

  const [companies, history, lines, years, flags, screens, quotes, readable, own, unread] = await Promise.all([
    boardCompanies(board.companyIds, viewerId),
    keys.length ? market.getHistory(board.companyIds, keys, [...new Set([span.periodType, ...(yearly ? ['ANNUAL' as const] : [])])]) : [],
    Promise.all(lineIds.map(async (id) => [id, await market.getStatementLines(id, { periodType: span.periodType, limit: span.count })] as const)).then((r) => new Map(r)),
    Promise.all(yearIds.map(async (id) => [id, await market.getStatementLines(id, { periodType: 'ANNUAL', limit: SCENARIO_HISTORY })] as const)).then((r) => new Map(r)),
    Promise.all(flagIds.map(async (id) => [id, await market.getRedFlags(id)] as const)).then((r) => new Map(r)),
    Promise.all(of('screen').map(async (b) => [b.id, await runScreen(b)] as const)).then((r) => new Map(r)),
    loadPassages(passages, viewerId),
    cited.length ? db.filing.findMany({ where: { AND: [{ id: { in: cited } }, visibleFiling(viewerId)] }, select: { id: true } }).then((r) => new Set(r.map((f) => f.id))) : new Set<string>(),
    market.own(), newerFiled(board.companyIds),
  ]);
  const points = new Map(history.map((h) => [h.instrument.id, h.points]));
  const sources: Sources = { board, companies, points, lines, years, flags, screens, quotes, readable, own };
  return {
    id: record.id, conversationId: record.conversationId, title: board.title, version: record.version, canUndo: record.canUndo, canRedo: record.canRedo, updatedAt: record.updatedAt.toISOString(),
    board, companies: board.companyIds.flatMap((id) => companies.get(id) ?? []),
    blocks: blocks.map((b) => {
      const { data, reason, notes = [], cautions = [] } = fill(b, sources);
      const companyIds = companiesOf(b, board).filter((id) => companies.has(id));
      const mine = data && b.type !== 'price' ? companyIds.filter((id) => own.has(id)).map((id) => companies.get(id)!.short) : [];
      return { id: b.id, type: b.type, request: b, heading: headingOf(b, board, companies, periodOf(b, data)), companyIds, data, reason, ...(cautions.length ? { cautions } : {}), notes: [...notes.filter((n) => n !== null), ...newerNotes(companyIds.filter((id) => { const u = unread.get(id); return u && endsAt(b.type, data, id, u); }), unread, (id) => companies.get(id)!.short), ...(mine.length ? [`${list(mine)}: from your report. Only you see ${mine.length === 1 ? 'these' : 'their'} figures.`] : [])] } as ResolvedBlock;
    }),
  };
}

/** "year to Mar 2026", for a block that shows one year. */
function periodOf(b: BoardBlock, data: unknown): string | undefined {
  const low = (s: string) => `${s[0].toLowerCase()}${s.slice(1)}`;
  if (b.type === 'chart' && b.kind === 'rank' && b.since === undefined && data) return low((data as { periods: { label: string }[] }).periods[0].label);
  if (b.type !== 'compare' || b.over !== 'latest' || !data) return undefined;
  const ends = new Set((data as { rows: { cells: { point: MetricPoint | null }[] }[] }).rows.flatMap((r) => r.cells.flatMap((c) => (c.point?.value != null ? [c.point.periodEnd.slice(0, 10)] : [])))), newest = [...ends].sort().at(-1);
  // One year in the heading only when it is the year of every cell.
  return newest && ends.size === 1 ? `year to ${formatPeriod(newest)}` : undefined;
}
/** Whether a block shows a figure of this company that ends with the accounts we hold, though a newer year has been filed. */
function endsAt(type: BoardBlock['type'], data: unknown, id: string, { held }: Unread): boolean {
  const newest = (ends: readonly (string | null | undefined)[]) => ends.flatMap((e) => e ?? []).sort().at(-1)?.slice(0, 7) === held.slice(0, 7);
  const d = data as Partial<Record<'tiles' | 'series' | 'rows' | 'lines', unknown[]>> & { line?: StatementLines; reportedEnds?: string[] } | null;
  if (!d) return false;
  if (type === 'tiles') return (d.tiles as { companyId: string; series: MetricSeries }[]).some((t) => t.companyId === id && newest([t.series.latest?.value != null ? t.series.latest.periodEnd : null]));
  if (type === 'compare' && d.rows) return (d.rows as { cells: CompareCell[] }[]).some((r) => r.cells.some((c) => c.companyId === id && newest([c.point?.periodEnd])));
  if (type === 'chart' || type === 'compare') return (d.series as { companyId: string; ends: (string | null)[]; values: (number | null)[] }[]).some((x) => x.companyId === id && newest(x.ends.filter((_, i) => x.values[i] !== null)));
  if (type === 'statements') return newest((d.lines as StatementLines[]).map((l) => l.periodEnd));
  return (type === 'moneyFlow' && newest([d.line?.periodEnd])) || (type === 'scenario' && newest(d.reportedEnds ?? []));
}

type ScreenResult = Awaited<ReturnType<typeof marketService.runScreen>> | { problem: string };
/** A screen that fails must not take the rest of the board with it. */
async function runScreen(b: Of<'screen'>): Promise<ScreenResult> {
  try { return await marketService.runScreen(screenQuerySchema.parse({ ...b.query, page: 1, pageSize: b.limit })); } catch (e) {
    if (e instanceof AppError) return { problem: e.message };
    log.error('board.screen_failed', { error: e instanceof Error ? e.name : 'unknown' });
    return { problem: 'This could not be loaded just now. Reload the board to try again.' };
  }
}

interface Sources {
  board: BoardRecord['board']; companies: Companies; points: ReadonlyMap<string, MetricPoint[]>; lines: ReadonlyMap<string, StatementLines[]>; /** Full years, whatever the board shows. */ years: ReadonlyMap<string, StatementLines[]>; flags: ReadonlyMap<string, RedFlag[]>;
  screens: ReadonlyMap<string, ScreenResult>; quotes: ReadonlyMap<string, PassageCitation>; readable: ReadonlySet<string>; own: ReadonlyMap<string, OwnFigures>;
}
/** Under the company's name, when the block shows several. */
const inName = (mine: readonly BoardCompany[], company: BoardCompany, texts: readonly string[]) => texts.map((t) => (mine.length > 1 ? `${company.short}: ${t[0].toLowerCase()}${t.slice(1)}` : t));
/** The yearly figures of one measure that a block shows, and no others: what is not on screen is not compared. */
interface Shown { company: BoardCompany; points: readonly MetricPoint[] }
const endsOf = (series: readonly { ends: readonly (string | null)[] }[]) => new Set(series.flatMap((x) => x.ends.flatMap((e) => e ?? [])));
const cautionsOf = (mine: readonly BoardCompany[], shown: readonly Shown[]) => [...new Set(mine.flatMap((c) => inName(mine, c, cautionsAmong(shown.filter((x) => x.company.id === c.id).flatMap((x) => x.points)))))];
/** `series` stands in the order of `entries`, as lineUp gives it. */
const inSeries = (entries: readonly Entry[], series: readonly { ends: readonly (string | null)[]; values: readonly (number | null)[] }[], periodType: MetricPoint['periodType']): Shown[] => entries.map((e, i) => {
  const ends = new Set(series[i].ends.filter((_, k) => series[i].values[k] !== null));
  return { company: e.company, points: e.series.history.filter((p) => p.periodType === periodType && ends.has(p.periodEnd.slice(0, 10))) };
});
/** A tile draws the last years it has room for, and its newest figure. */
const inTile = ({ company, series }: Entry): Shown => { const ends = new Set(fromMetrics({ series: [series], periodType: 'ANNUAL' }).ends); return { company, points: series.history.filter((p) => p.periodType === 'ANNUAL' && (p === series.latest || ends.has(p.periodEnd.slice(0, 10)))) }; };
/** What is known of a company's years: from the person's own report, or from the reviewed list. */
const breaksOf = (id: string, s: Sources, anyEnd: string | undefined) => s.own.get(id)?.breaks ?? mergerBreaks(mergersOf(id), anyEnd);
const empty = (reason: string): Filled => ({ data: null, reason });

/** One measure of one company, with the latest full year chosen by the rule the rest of the product uses. */
function entry(s: Sources, company: BoardCompany, key: string): Entry[] {
  const definition = METRIC_BY_KEY.get(key);
  if (!definition) return [];
  const fits = applies(definition, company);
  const history = (s.points.get(company.id) ?? []).filter((p) => p.key === key);
  const annual = history.filter((p) => p.periodType === 'ANNUAL');
  const end = latestPeriods(annual).get(`${key}|ANNUAL`);
  const series: MetricSeries = { definition, history, latest: annual.find((p) => p.periodEnd === end) ?? null };
  return [{ company, series, reason: !fits ? `Not a meaningful measure for ${KIND[company.entityType]}.` : history.length || company.coverage ? null : NO_ACCOUNTS }];
}

function fill(b: BoardBlock, s: Sources): Filled {
  const mine = companiesOf(b, s.board).flatMap((id) => s.companies.get(id) ?? []);
  switch (b.type) {
    case 'tiles': {
      const entries = mine.flatMap((c) => b.metricKeys.flatMap((k) => entry(s, c, k)));
      const tiles = entries.map(({ company, series, reason }) => ({ companyId: company.id, series, reason: series.latest?.value != null ? null : reason ?? series.latest?.reason ?? 'We hold no full-year figure for this measure.' }));
      return tiles.length ? { data: { tiles }, reason: null, notes: statedNotes(entries), cautions: cautionsOf(mine, entries.map(inTile)) } : empty('There is nothing to show here.');
    }
    case 'chart': {
      const entries = mine.flatMap((c) => b.metricKeys.flatMap((k) => entry(s, c, k)));
      const focus = b.focus && mine.some((c) => c.id === b.focus) ? b.focus : null;
      if (b.kind === 'rank') return b.since === undefined ? ranking(entries, focus, s, b.until) : changing(entries, focus, s, b.since, b.until);
      const { periods, series, notes } = lineUp(entries, s.board.span, s.board.companyIds);
      const drawn = series.filter((x) => x.values.some((v) => v !== null));
      const missing = series.flatMap((x, i) => (drawn.includes(x) ? [] : [`${x.name}: ${entries[i].reason ?? whyEmpty(x.reasons, s.board.span.periodType)}`]));
      if (!drawn.length) return empty(missing.join(' ') || 'There is nothing to show here.');
      const [first, second] = drawn;
      const combo = b.kind === 'combo' && drawn.length === 2;
      const amounts = drawn.find((x) => x.currency);
      return { data: { kind: b.kind === 'combo' && !combo ? 'bars' : b.kind, focus, higherIsBetter: null, unit: first.unit, lineUnit: combo ? second.unit : null, currency: amounts?.currency ?? null, periods, series: drawn }, reason: null, notes: [...notes, ...missing, ...statedNotes(entries, endsOf(drawn))], cautions: cautionsOf(mine, inSeries(entries, series, s.board.span.periodType)) };
    }
    case 'compare': return b.over === 'latest' ? latestTable(b, mine, s) : spanTable(b, mine, s);
    case 'statements': {
      const lines = s.lines.get(b.companyId) ?? [], [company] = mine;
      if (!company || !lines.length) return empty(noLines(company, s));
      const lender = company.entityType === 'BANK' || company.entityType === 'NBFC';
      const statement = (lender ? LENDER_STATEMENTS : GENERAL_STATEMENTS).find((x) => x.id === b.statement)!;
      const rows = rowsFor(statement, lines);
      return { data: { statement: b.statement, title: statement.title, rows, lines }, reason: null, notes: gapNotes(statement, lines), cautions: cautionsOfYears(lines, breaksOf(b.companyId, s, lines[0].periodEnd.slice(0, 10)), rows.map((r) => r.key)) };
    }
    case 'moneyFlow': {
      const line = s.lines.get(b.companyId)?.[0];
      if (!line) return empty(noLines(mine[0], s));
      const built = buildFlow(flowInput(line.values));
      return 'reason' in built ? empty(built.reason) : { data: { line }, reason: null, notes: built.flow.notes };
    }
    case 'redFlags': {
      const known = mine.filter((c) => c.coverage);
      const without = mine.filter((c) => !c.coverage);
      return known.length ? { data: { companies: known.map((c) => ({ companyId: c.id, flags: s.flags.get(c.id) ?? [] })) }, reason: null, notes: without.length ? [`${list(without.map((c) => c.short))}: ${NO_ACCOUNTS}`] : [] } : empty(NO_ACCOUNTS);
    }
    case 'screen': {
      const r = s.screens.get(b.id)!;
      if ('problem' in r) return empty(r.problem);
      return { data: { rows: r.rows, total: r.total, missingData: r.missingData, columns: columnsFor({ ...b.query, page: 1, pageSize: b.limit }, PLAIN_LOOK) }, reason: null, notes: r.missingData ? [`${r.missingData} ${r.missingData === 1 ? 'company was' : 'companies were'} left out because we lack one of these figures.`] : [] };
    }
    case 'quotes': {
      const quotes = b.passages.flatMap((p) => s.quotes.get(passageKey(p)) ?? []);
      const gone = b.passages.length - quotes.length;
      if (!quotes.length) return empty('The document these words came from is no longer available to you.');
      return { data: { quotes }, reason: null, notes: gone ? [`${gone} ${gone === 1 ? 'quote is' : 'quotes are'} not shown, because the document is no longer available to you.`] : [] };
    }
    case 'note': {
      // "deleted" is what a citation is changed to when its document is deleted. The words are gone already.
      const hidden = b.citations.some((c) => {
        const behind = c.type === 'passage' ? [c.filingId] : reportsBehind(c.provenance.source);
        // A private figure whose document we cannot name is shown to nobody.
        return behind.some((id) => id !== 'deleted' && !s.readable.has(id)) || (c.provenance.licence === 'USER' && !behind.length);
      });
      return hidden ? empty('This note rests on a document that is no longer available to you.') : { data: { text: b.text, by: b.by, citations: b.citations, at: b.at ?? null }, reason: null };
    }
    case 'price': return mine[0] ? { data: { instrument: mine[0] }, reason: null } : empty('We do not know this company.');
    case 'scenario': {
      const [company] = mine, years = s.years.get(b.companyId) ?? [];
      if (!company || !years.length) return empty(company?.coverage ? `We hold no yearly accounts for ${company.short}.` : NO_ACCOUNTS);
      const result = projectScenario({ entityType: company.entityType, years, assumptions: b.assumptions, ahead: b.years, mergers: s.own.get(company.id)?.mergers ?? mergersOf(company.id) });
      if ('error' in result) return empty(result.error);
      const { currency } = result;
      if (currency !== 'INR' && currency !== 'USD') return empty('The currency of these accounts is not known.');
      return { data: { ...result, currency, source: years[0].provenance }, reason: null, notes: [...result.notes, ...(indianFiler(company.id)?.notes ?? [])], cautions: cautionsOfYears(years, breaksOf(company.id, s, years[0].periodEnd.slice(0, 10)), SCENARIO_ROWS, result.reportedEnds) };
    }
  }
}
const noLines = (c: BoardCompany | undefined, s: Sources) => (c && !c.coverage ? NO_ACCOUNTS : `We hold no ${s.board.span.periodType === 'ANNUAL' ? 'yearly' : 'quarterly'} accounts for ${c?.short ?? 'this company'}.`);
/** One reason when they are all the same, which they usually are. */
function whyEmpty(reasons: readonly (string | null)[], periodType: 'ANNUAL' | 'QUARTER'): string {
  const known = [...new Set(reasons.filter((r) => r !== null))];
  return known.length === 1 && !/this period/.test(known[0]) ? known[0] : known.find((r) => !/this period/.test(r)) ?? `We hold no ${periodType === 'ANNUAL' ? 'yearly' : 'quarterly'} figures.`;
}

/** The year each column ended in. */
const yearsOf = (periods: readonly unknown[], series: readonly { ends: readonly (string | null)[] }[]) => periods.map((_, i) => Number(series.flatMap((x) => x.ends[i] ?? [])[0]?.slice(0, 4)));
const companyOf = (entries: readonly Entry[], x: { companyId: string }) => entries.find((e) => e.company.id === x.companyId)!.company;
/** The figure behind one value, with the report it came from, which may be older than the newest one. */
const pointAt = (entries: readonly Entry[], x: { companyId: string; ends: readonly (string | null)[] }, at: number) => entries.find((e) => e.company.id === x.companyId)!.series.history.find((p) => p.periodType === 'ANNUAL' && p.periodEnd.slice(0, 10) === x.ends[at]);
/** The newest full year that every company with this measure has. When there is none, the one that most of them have. */
function ranking(entries: readonly Entry[], focus: string | null, s: Sources, year?: number): Filled {
  const { periods, series, notes } = lineUp(entries, { periodType: 'ANNUAL', count: BOARD_LIMITS.maxYears }, s.board.companyIds);
  const years = yearsOf(periods, series), held = series.flatMap((x) => x.values.flatMap((v, i) => (v === null ? [] : [years[i]]))), shown = year ?? sharedYear(held), at = shown === null ? -1 : years.indexOf(shown);
  if (year !== undefined && at < 0) return empty(`We do not hold the figures of ${year} for these companies.`);
  const missing = series.flatMap((x, i) => (at >= 0 && x.values[at] !== null ? [] : [`${x.name}: ${entries[i].reason ?? `not in the comparison, because we have no figure for ${periods[at]?.short ?? 'this year'}.`}`]));
  if (at < 0) return empty(missing.join(' ') || 'There is nothing to show here.');
  const later = year === undefined ? series.filter((x) => x.values.some((v, i) => v !== null && years[i] > shown!)).map((x) => x.name) : [];
  if (later.length) missing.push(`Only ${list(later)} ${later.length === 1 ? 'has' : 'have'} a newer figure so far.`);
  const { definition: d } = entries[0].series, best = d.higherIsBetter === false ? 1 : -1;
  if (!series.some((x) => x.values[at] !== null)) return empty(`We hold no figure of ${shown} for these companies. ${missing.join(' ')}`.trim());
  const same = entries.map((e) => pointAt(entries, series.find((x) => x.companyId === e.company.id)!, at)), apart = new Map(series.flatMap((x) => { const why = unlikeOthers(pointAt(entries, x, at), same); return why ? [[x.companyId, why] as const] : []; }));
  // What is measured another way stands after the order, with its reason.
  const order = series.filter((x) => x.values[at] !== null).sort((a, b) => Number(apart.has(a.companyId)) - Number(apart.has(b.companyId)) || (a.values[at]! - b.values[at]!) * best);
  const drawn = order.map((x) => ({ ...x, values: [x.values[at]], reasons: [null], ends: [x.ends[at]], source: pointAt(entries, x, at)?.provenance ?? x.source, ...(apart.has(x.companyId) ? { apart: apart.get(x.companyId)! } : {}) }));
  return { data: { kind: 'rank', focus, higherIsBetter: d.higherIsBetter, unit: d.unit, lineUnit: null, currency: drawn.find((x) => x.currency)?.currency ?? null, periods: [periods[at]], series: drawn }, reason: null, notes: [...notes, ...missing, ...statedNotes(entries, endsOf(drawn))], cautions: cautionsOf(drawn.map((x) => companyOf(entries, x)), drawn.map((x) => ({ company: companyOf(entries, x), points: [pointAt(entries, x, 0) ?? []].flat() }))) };
}

/** How far one percentage moved at each company between the same two years, the most improved first. */
function changing(entries: readonly Entry[], focus: string | null, s: Sources, since: number, until?: number): Filled {
  const { periods, series, notes } = lineUp(entries, { periodType: 'ANNUAL', count: BOARD_LIMITS.maxYears }, s.board.companyIds);
  const years = yearsOf(periods, series), newest = sharedYear(series.flatMap((x) => x.values.flatMap((v, i) => (v === null ? [] : [years[i]]))));
  const from = years.indexOf(since), to = years.indexOf(until ?? newest ?? -1);
  if (from < 0 || to <= from) return empty(`We do not hold the figures of ${from < 0 ? since : until ?? 'a later year'} for these companies.`);
  const ends = (at: number) => entries.map((e) => pointAt(entries, series.find((x) => x.companyId === e.company.id)!, at)), apart = series.flatMap((x) => { const why = unlikeOthers(pointAt(entries, x, from), ends(from)) ?? unlikeOthers(pointAt(entries, x, to), ends(to)); return why ? [{ x, why }] : []; });
  const both = series.filter((x) => x.values[from] !== null && x.values[to] !== null && !apart.some((o) => o.x === x));
  const missing = [...apart.map(({ x, why }) => `${x.name}: not in the order, because ${why}.`), ...series.filter((x) => !both.includes(x) && !apart.some((o) => o.x === x)).map((x) => `${x.name}: not in the comparison, because we have no figure for ${periods[x.values[from] === null ? from : to].short}.`)];
  if (both.length < 2) return empty(missing.join(' '));
  const { definition: d } = entries[0].series, best = d.higherIsBetter === false ? 1 : -1;
  const drawn = both.map((x) => ({ ...x, change: pointsBetween(x.values[from]!, x.values[to]!).points, values: [x.values[from], x.values[to]], reasons: [null, null], ends: [x.ends[from], x.ends[to]], source: pointAt(entries, x, to)?.provenance ?? x.source, earlier: pointAt(entries, x, from)?.provenance ?? null })).sort((a, b) => (a.change - b.change) * best || a.name.localeCompare(b.name));
  return { data: { kind: 'rank', focus, higherIsBetter: d.higherIsBetter, unit: d.unit, lineUnit: null, currency: null, periods: [periods[from], periods[to]], series: drawn }, reason: null, notes: [...notes, ...missing, ...statedNotes(entries, endsOf(drawn))], cautions: both.flatMap((x) => { const company = companyOf(entries, x), own = cautionsOf([company], [{ company, points: [from, to].flatMap((i) => pointAt(entries, x, i) ?? []) }]).map((t) => `${company.short}: ${t[0].toLowerCase()}${t.slice(1)}`); return own.length ? own : mergedBetween(company.id, company.short, x.ends[from]!, x.ends[to]!); }) };
}

/** Said in the cell itself when a figure is not like the others of its row or of the table: it must not be read as one of them. */
function noteOf(p: MetricPoint, row: readonly MetricPoint[]): { note?: string } {
  if (p.stated?.unlike) return { note: 'measured another way' };
  return p.stated || !row.some((x) => x.stated) ? {} : { note: 'worked out by us from its accounts' };
}
function latestTable(b: Of<'compare'>, mine: BoardCompany[], s: Sources): Filled {
  const rows = b.metricKeys.flatMap((key) => {
    const entries = mine.flatMap((c) => entry(s, c, key));
    if (!entries.length) return [];
    const { definition: d } = entries[0].series;
    const known = entries.flatMap((e) => (e.series.latest?.value != null ? [e.series.latest] : []));
    const oneScale = new Set(known.map((p) => p.currency)).size <= 1;
    const most = Math.max(...known.map((p) => Math.abs(p.value!)), 0);
    const cells = entries.map(({ company, series: { latest }, reason }): CompareCell => ({
      companyId: company.id, point: latest?.value != null ? latest : null, reason: latest?.value != null ? null : reason ?? latest?.reason ?? 'We hold no full-year figure for this measure.',
      ...(latest?.value != null ? noteOf(latest, known) : {}),
      share: latest?.value != null && oneScale && most > 0 ? (Math.abs(latest.value) / most) * 100 : null,
    }));
    return [{ metricKey: key, label: d.label, plain: d.plain, unit: d.unit, higherIsBetter: d.higherIsBetter, cells }];
  });
  // A row that is ours alone, in a table of ratios the banks print.
  if (rows.some((r) => r.cells.some((c) => c.point?.stated))) for (const r of rows) for (const c of r.cells) if (c.point && !c.point.stated && !c.note && r.unit === 'percent') c.note = 'worked out by us from its accounts';
  if (!rows.length || !mine.length) return empty('There is nothing to show here.');
  // The day the newest full year of each company ended. Valuation figures carry the date of the price instead.
  const ends = new Map(mine.map((c) => [c.short, rows.flatMap((r) => { const p = r.cells.find((x) => x.companyId === c.id)?.point; return p ? [p.periodEnd] : []; }).sort().at(-1)]));
  const known = [...ends].filter((e): e is [string, string] => e[1] !== undefined);
  const differ = new Set(known.map(([, e]) => formatPeriod(e))).size > 1;
  return {
    data: { over: 'latest', rows }, reason: null,
    notes: [differ ? `The latest full years ended at different times: ${known.map(([n, e]) => `${n} ${formatPeriod(e)}`).join(', ')}.` : null, rows.some((r) => r.unit === 'currency') ? currencyNote(mine) : null, ...statedNotes(b.metricKeys.flatMap((k) => mine.flatMap((c) => entry(s, c, k))))],
    cautions: cautionsOf(mine, rows.flatMap((r) => r.cells.flatMap((x) => { const company = mine.find((c) => c.id === x.companyId); return x.point && company ? [{ company, points: [x.point] }] : []; }))),
  };
}
function spanTable(b: Of<'compare'>, mine: BoardCompany[], s: Sources): Filled {
  const entries = b.metricKeys.flatMap((k) => mine.flatMap((c) => entry(s, c, k)));
  const { periods, series, notes } = lineUp(entries, s.board.span, s.board.companyIds);
  if (!periods.length) return empty(series.length ? `${mine[0]?.short}: ${entries[0].reason ?? whyEmpty(series[0].reasons, s.board.span.periodType)}` : 'There is nothing to show here.');
  return { data: { over: 'span', periods, series }, reason: null, notes: [...notes, series.some((x) => x.unit === 'currency') ? currencyNote(mine) : null, ...statedNotes(entries, endsOf(series))], cautions: cautionsOf(mine, inSeries(entries, series, s.board.span.periodType)) };
}
