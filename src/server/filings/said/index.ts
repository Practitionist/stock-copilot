import 'server-only';
import { DOCUMENT_TYPES, MAX_ASKED_DOCUMENTS, saidSchema, type DocumentType, type SaidIn, type SaidView } from '@/contracts';
import { Prisma } from '@/generated/prisma/client';
import { displayName } from '@/lib/company-name';
import { likeEscape } from '@/server/lib/like';
import { db } from '@/server/db';
import { mentionsOf, readSaid } from './extract';
import { compareSaid, type SaidDocument } from './match';

/** The newest documents of one company that are set against each other. */
const MOST = 12;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const typeOf = (type: string): DocumentType => DOCUMENT_TYPES.find((t) => t === type) ?? 'OTHER';
const withCompany = { instrument: { select: { id: true, name: true, country: true } } } as const;
type Row = Prisma.FilingGetPayload<{ include: typeof withCompany }>;

/** Read once and kept with the document. Older documents, and those read by earlier rules, get it the first time it is needed. */
async function saidIn(row: Row): Promise<SaidIn> {
  const kept = saidSchema.safeParse(row.said);
  if (kept.success) return kept.data;
  const said = readSaid(typeOf(row.type), await db.documentChunk.findMany({ where: { filingId: row.id }, orderBy: { ordinal: 'asc' }, select: { page: true, section: true, text: true } }));
  await db.filing.updateMany({ where: { id: row.id, createdAt: row.createdAt }, data: { said } });
  return said;
}

/** The person's other documents of the company of this one. */
export function sameCompany(row: Pick<Row, 'id' | 'instrumentId' | 'companyName'>, userId: string): Prisma.FilingWhereInput | null {
  const company = row.instrumentId ? { instrumentId: row.instrumentId } : row.companyName ? { instrumentId: null, companyName: { equals: likeEscape(row.companyName), mode: 'insensitive' as const } } : null;
  return company && { ...company, ownerUserId: userId, status: 'INDEXED' };
}

/**
 * What the company said would happen against what it reported later, from the person's own documents. `only` limits it to
 * these documents. Null when there are not two of different periods. Computed by code: no AI sees or changes it.
 */
export async function saidAndReported(userId: string, filingId: string, only?: readonly string[]): Promise<SaidView | null> {
  const row = await db.filing.findFirst({ where: { id: filingId, ownerUserId: userId, status: 'INDEXED' }, include: withCompany });
  const where = row && sameCompany(row, userId);
  if (!row || !where) return null;
  const rows = await db.filing.findMany({ where: { AND: [where, ...(only ? [{ id: { in: [...only] } }] : [])] }, include: withCompany, orderBy: [{ periodEnd: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], take: only ? MAX_ASKED_DOCUMENTS : MOST });
  if (new Set(rows.map((r) => day(r.periodEnd) ?? day(r.filedAt)).filter(Boolean)).size < 2) return null;
  const said = await Promise.all(rows.map(saidIn));
  // An event is found again by its own words, so only passages with those words are fetched.
  const words = said.flatMap((s) => s.events.map((e) => e.words));
  const parts = words.length ? await db.$queryRaw<{ filingId: string; page: number | null; section: string | null; text: string }[]>`
    SELECT filing_id AS "filingId", page, section, text FROM document_chunks WHERE filing_id = ANY(${rows.map((r) => r.id)}) AND (${Prisma.join(words.map((all) => Prisma.sql`(${Prisma.join(all.map((w) => Prisma.sql`text ILIKE ${`%${likeEscape(w)}%`}`), ' AND ')})`), ' OR ')}) ORDER BY ordinal LIMIT 300` : [];
  const documents = rows.map((r, i): SaidDocument => ({ id: r.id, title: r.title, sourceUrl: r.sourceUrl, type: typeOf(r.type), periodEnd: day(r.periodEnd), date: day(r.filedAt), said: said[i], mentions: (w) => mentionsOf(typeOf(r.type), parts.filter((p) => p.filingId === r.id), w) }));
  const name = row.instrument ? displayName(row.instrument.name) : row.companyName!;
  // An Indian company's year ends in March. A company that is not in our list is taken for Indian when it is a "Limited".
  const indian = row.instrument ? row.instrument.country === 'IN' : /\b(?:limited|ltd)\b/i.test(name);
  const yearly = rows.find((r) => r.type === 'ANNUAL_REPORT' && r.periodEnd)?.periodEnd, yearEnds = yearly ? yearly.getUTCMonth() + 1 : indian ? 3 : null;
  return { company: name, documents: documents.map(({ id, title, periodEnd }) => ({ id, title, periodEnd })), rows: compareSaid(documents, { today: new Date().toISOString().slice(0, 10), yearEnds, home: indian ? '₹' : '$' }) };
}
