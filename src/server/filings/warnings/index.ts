import 'server-only';
import { warningsSchema, type WarningId, type WarningItem, type WarningQuote, type WarningsIn, type WarningsView, type WarningState } from '@/contracts';
import type { Filing } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { sameCompany } from '../said';
import { findWarnings } from './find';

type Row = Pick<Filing, 'id' | 'title' | 'sourceUrl' | 'periodEnd' | 'warnings' | 'createdAt'>;
const select = { id: true, title: true, sourceUrl: true, periodEnd: true, warnings: true, createdAt: true } as const;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const head = ({ id, title, sourceUrl, periodEnd }: Row) => ({ id, title, sourceUrl, periodEnd: day(periodEnd) });

/** Found once and kept with the report. One added before this existed, or read by earlier rules, gets it when it is first asked for. */
async function warningsIn(row: Row): Promise<WarningsIn> {
  const kept = warningsSchema.safeParse(row.warnings);
  if (kept.success) return kept.data;
  const warnings = findWarnings(await db.documentChunk.findMany({ where: { filingId: row.id }, orderBy: { ordinal: 'asc' }, select: { page: true, text: true } }));
  // A document deleted and sent again can have the same id. These words are of the one that was read.
  await db.filing.updateMany({ where: { id: row.id, createdAt: row.createdAt }, data: { warnings } });
  return warnings;
}

const isYearBefore = (was: string, now: string): boolean => Number(now.slice(0, 4)) - Number(was.slice(0, 4)) === 1 && was.slice(5, 7) === now.slice(5, 7);
const SHOWN = 3;
/** "None" only when the report denies the whole of it and nothing points the other way. */
export const stateOf = ({ id, found, none, signs, narrow }: WarningsIn['items'][number]): WarningState => (id === 'key-matters' ? (found.length ? 'USUAL' : 'NOT_FOUND')
  : found.length ? 'FOUND' : narrow.length || (none.length && signs.length) ? 'LOOK' : none.length ? 'NONE' : 'NOT_FOUND');
const wordsOf = (i: WarningsIn['items'][number], state: WarningState) => (state === 'NONE' ? i.none : state === 'LOOK' ? [...i.signs, ...i.narrow] : i.found);
/** From each place first, so that the group's auditor is not hidden behind three lines of the company's own. */
function spread<Q extends { place: string }>(all: readonly Q[], most: number): Q[] {
  const first = [...new Map(all.toReversed().map((q) => [q.place, q])).values()];
  return all.filter((q) => first.includes(q)).concat(all.filter((q) => !first.includes(q))).slice(0, most).sort((a, b) => all.indexOf(a) - all.indexOf(b));
}
/** Pure: what is shown of this year, beside the same check of the year before. */
export function itemsOf(now: WarningsIn, before: WarningsIn | null, yearBefore = false): WarningItem[] {
  const shown: { id: WarningId; q: WarningQuote }[] = [], same = (a: WarningQuote, b: WarningQuote) => a.page === b.page && (a.quote.includes(b.quote) || b.quote.includes(a.quote));
  return now.items.map((i) => {
    const state = stateOf(i), was = before?.items.find((b) => b.id === i.id), all = wordsOf(i, state);
    const earlier = (q: WarningQuote) => (state === 'FOUND' ? shown.find((s) => same(s.q, q))?.id : undefined), side = all.filter((q) => !earlier(q)), quotes = spread(side, SHOWN);
    const see = [...new Set(all.flatMap((q) => earlier(q) ?? []))];
    if (state === 'FOUND') shown.push(...quotes.map((q) => ({ id: i.id, q })));
    const wasState = was && stateOf(was), said = was && wasState ? wordsOf(was, wasState)[0] ?? null : null;
    return { id: i.id, state, narrow: state === 'LOOK' && !i.signs.length, quotes, see, more: Math.max(0, side.length - SHOWN), also: state === 'FOUND' || state === 'LOOK' ? i.none[0] ?? (state === 'LOOK' && i.signs.length ? i.narrow[0] : null) ?? null : null, before: was && wasState ? { state: wasState, quote: said, isNew: yearBefore && state === 'FOUND' && wasState === 'NONE' && i.found.some((q) => q.place === said?.place) } : null };
  });
}

/** What this report of the person says about things people look at twice, with the report of the year before beside it. No AI takes part. */
export async function getWarnings(userId: string, filingId: string): Promise<WarningsView> {
  const row = await db.filing.findFirst({ where: { id: filingId, ownerUserId: userId, status: 'INDEXED', type: 'ANNUAL_REPORT' }, select: { ...select, instrumentId: true, companyName: true } });
  if (!row) throw new AppError('NOT_FOUND', 'We could not find that annual report.');
  const same = row.periodEnd ? sameCompany(row, userId) : null;
  const older = same && await db.filing.findFirst({ where: { ...same, type: 'ANNUAL_REPORT', periodEnd: { lt: row.periodEnd! } }, orderBy: { periodEnd: 'desc' }, select });
  const [now, before, figures] = await Promise.all([warningsIn(row), older ? warningsIn(older) : null, import('@/server/reports').then((r) => r.flagsInReport(userId, row.id))]);
  return { document: head(row), previous: older ? head(older) : null, audited: now.audited, items: itemsOf(now, before, !!older && isYearBefore(day(older.periodEnd)!, day(row.periodEnd)!)), figures: figures ? { state: 'READY', ...figures } : { state: 'NOT_READ', basis: null, flags: [] } };
}
