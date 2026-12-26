import 'server-only';
import { WITHOUT_ACCOUNTS } from './held';
import { reportEditsSchema, type RedFlag, type ReadReport, type ReportEdits, type ReportFiguresView } from '@/contracts';
import { displayName } from '@/lib/company-name';
import type { Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { financeEngine } from '@/server/finance';
import { AppError } from '@/server/lib/errors';
import { toDate } from '@/server/market/statements';
import { changesIn } from './read/read';
import { accountsOf, BASES, editedTables, entityOfReport, NO_EDITS } from './figures';
import { otherReports } from './private-figures';
import { LEASE_MS } from './reading';
import { failedChecks, viewOf } from './view';

export { startReading } from './reading';
export { viewerMarket, type ViewerMarket } from './viewer-market';
export { reportsBehind } from './source';

const missing = () => new AppError('NOT_FOUND', 'We could not find that document.');
const moved = () => new AppError('CONFLICT', 'These figures changed in the meantime, perhaps in another tab. Load the page again.');
const json = (v: unknown) => v as Prisma.InputJsonValue;
const editsOf = (v: unknown): ReportEdits => { const p = reportEditsSchema.safeParse(v); return p.success ? p.data : NO_EDITS; };
const STOPPED = 'The reading stopped before it finished. Try again.';

/** The document with its reading, only for its owner. */
async function load(userId: string, filingId: string) {
  const filing = await db.filing.findFirst({ where: { id: filingId, ownerUserId: userId }, select: { id: true, title: true, storageKey: true, sourceUrl: true, instrument: { select: { id: true, name: true, coverage: true } }, report: true } });
  if (!filing || (!filing.storageKey && !filing.sourceUrl)) throw missing();
  return filing;
}
type Loaded = Awaited<ReturnType<typeof load>>;

async function viewFrom(userId: string, f: Loaded): Promise<ReportFiguresView> {
  const { report: r, instrument: i } = f;
  const died = r?.status === 'READING' && Date.now() - r.startedAt.getTime() > LEASE_MS;
  const shown = r && (r.status === 'REVIEW' || r.status === 'CONFIRMED') && r.read ? viewOf(r.read as unknown as ReadReport, editsOf(r.edits), i ? await otherReports(userId, i.id, f.id) : []) : null;
  return {
    filingId: f.id, title: f.title, company: i && { id: i.id, name: displayName(i.name), covered: i.coverage && !(await db.instrument.count({ where: { AND: [{ id: i.id }, WITHOUT_ACCOUNTS] } })) }, status: !r ? 'NONE' : died ? 'FAILED' : r.status, error: died ? STOPPED : r?.error ?? null, revision: r?.revision ?? 0, inUse: r?.confirmedRevision ?? null,
    ...(shown ?? { entityType: 'GENERAL', notes: [], accounts: [], tables: [], printed: {}, spare: [], edits: NO_EDITS }),
  };
}
export const getReportFigures = async (userId: string, filingId: string): Promise<ReportFiguresView> => viewFrom(userId, await load(userId, filingId));

/** Our accounting checks on the figures printed in this one report, as read and corrected so far. Null until they have been read. */
export async function flagsInReport(userId: string, filingId: string): Promise<{ basis: 'CONSOLIDATED' | 'STANDALONE'; flags: RedFlag[] } | null> {
  const report = await db.reportRead.findFirst({ where: { filingId, filing: { ownerUserId: userId } }, select: { read: true, edits: true } });
  if (!report?.read) return null;
  // The group's accounts when there are any, as everywhere else.
  const read = report.read as unknown as ReadReport, edits = editsOf(report.edits), accounts = accountsOf(read, edits)[0], entityType = entityOfReport(read, edits);
  if (!accounts) return null;
  const annual = [...accounts.items].map(([periodEnd, items]) => ({ id: periodEnd, basis: accounts.basis, periodType: 'ANNUAL' as const, periodEnd, currency: accounts.currency, items }));
  return { basis: accounts.basis, flags: financeEngine.detectRedFlags(financeEngine.computeMetrics({ entityType, annual, quarterly: [], price: null, shareholding: [] }), entityType) };
}

/** Keeps the person's corrections. What is in use on boards does not change until they confirm again. */
export async function saveReportEdits(userId: string, filingId: string, revision: number, edits: ReportEdits): Promise<ReportFiguresView> {
  const { count } = await db.reportRead.updateMany({ where: { filingId, revision, status: { in: ['REVIEW', 'CONFIRMED'] }, filing: { ownerUserId: userId } }, data: { edits: json(edits), revision: { increment: 1 }, status: 'REVIEW' } });
  const now = await load(userId, filingId);
  if (!count) throw moved();
  return viewFrom(userId, now);
}

/**
 * Puts the figures into use for this person. They are worked out here from the text on the page and the saved
 * corrections. The browser says only which revision it showed and how many checks it said had failed.
 */
export async function confirmReport(userId: string, filingId: string, input: { revision: number; failedChecks: number }): Promise<ReportFiguresView> {
  const f = await load(userId, filingId), { report: r } = f;
  if (!r || r.revision !== input.revision || !r.read || (r.status !== 'REVIEW' && r.status !== 'CONFIRMED')) throw moved();
  if (!f.instrument) throw new AppError('INVALID_INPUT', 'Choose the company this report belongs to first.');
  const read = r.read as unknown as ReadReport, edits = editsOf(r.edits), entityType = entityOfReport(read, edits);
  const view = await viewFrom(userId, f), failed = failedChecks(view.accounts);
  if (failed !== input.failedChecks) throw new AppError('CONFLICT', 'The checks changed since you looked. Load the page again.', { failed });
  const changes = changesIn(editedTables(read, edits));
  const data = accountsOf(read, edits).flatMap((a) => {
    const kept = a.periods.filter((p) => Object.keys(a.items.get(p.end)!).length > 0);
    return kept.map((p) => ({ filingId, basis: a.basis, periodEnd: toDate(p.end), reportEnd: toDate(a.periods[0].end), entityType, currency: a.currency, items: json(a.items.get(p.end)), integrity: json([...financeEngine.checkIntegrity(a.items.get(p.end)!), ...changes.filter((c) => c.basis === a.basis && c.end === p.end).map((c) => ({ rule: c.kind, detail: c.label })), ...(p.restated ? [{ rule: 'restated', detail: '' }] : [])]),
      places: json(Object.fromEntries(Object.entries(a.traced.get(p.end)!).map(([item, t]) => [item, t!.from]))) }));
  });
  if (!data.length) throw new AppError('INVALID_INPUT', 'There is no figure to use yet. Choose the unit of the pages, or leave this document as it is.');
  await db.$transaction(async (tx) => {
    // Locks the reading, so a correction saved at the same moment comes before or after, never in between.
    const { count } = await tx.reportRead.updateMany({ where: { filingId, revision: input.revision, status: { in: ['REVIEW', 'CONFIRMED'] }, filing: { ownerUserId: userId } }, data: { status: 'CONFIRMED', confirmedRevision: input.revision } });
    if (!count) throw moved();
    await tx.reportStatement.deleteMany({ where: { filingId } });
    await tx.reportStatement.createMany({ data });
  });
  return getReportFigures(userId, filingId);
}

/** Takes the figures out of use. The document and the corrections stay. */
export async function stopUsingReport(userId: string, filingId: string): Promise<ReportFiguresView> {
  await load(userId, filingId);
  await db.$transaction([
    db.reportStatement.deleteMany({ where: { filing: { id: filingId, ownerUserId: userId } } }),
    db.reportRead.updateMany({ where: { filingId, status: 'CONFIRMED', filing: { ownerUserId: userId } }, data: { status: 'REVIEW' } }),
    db.reportRead.updateMany({ where: { filingId, filing: { ownerUserId: userId } }, data: { confirmedRevision: null } }),
  ]);
  return getReportFigures(userId, filingId);
}

/** Charts of its company use figures of this document. */
export const figuresInUse = async (userId: string, filingId: string): Promise<boolean> => (await db.reportStatement.count({ where: { filingId, filing: { ownerUserId: userId } } })) > 0;

/** For the list of documents. */
export async function reportStatuses(userId: string): Promise<Map<string, 'READING' | 'REVIEW' | 'CONFIRMED' | 'FAILED'>> {
  const rows = await db.reportRead.findMany({ where: { filing: { ownerUserId: userId } }, select: { filingId: true, status: true } });
  return new Map(rows.map((r) => [r.filingId, r.status]));
}
export { BASES };
