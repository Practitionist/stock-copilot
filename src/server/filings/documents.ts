import 'server-only';
import { DOCUMENT_TYPES, openingSchema, type AskedDocument, type DocumentChange, type DocumentType, type DocumentView, type FilingSummary, type Opening } from '@/contracts';
import { Prisma, type Filing } from '@/generated/prisma/client';
import { displayName } from '@/lib/company-name';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { assertTransferLeft, rateLimit, spendTransfer } from '@/server/lib/rate-limit';
import { fetchPdf } from './link/open';
import { checkAddress } from './link/rules';
import { toFilingSummary } from './list';
import { openingOf } from './read/opening';
import { sameCompany } from './said';
import { documentStorage } from './storage';
import { assertKnownCompany, assertRoomForUpload, hashOf, ingestUpload } from './uploads';

/** A person's own documents: read from a link, looked at and corrected. */
const missing = () => new AppError('NOT_FOUND', 'We could not find that document.');
export const typeOf = (type: string): DocumentType => DOCUMENT_TYPES.find((t) => t === type) ?? 'OTHER';
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const toDate = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`) : null);
/** Everyone together, so that many people cannot use us to burden one site. */
const SITE = { max: 120, windowSec: 3600 };
/** The one way to a link. Every site it leads to is counted, and so is what it sends. */
const fetchFor = (userId: string, url: string) => fetchPdf(url, { site: (host) => rateLimit(`link-site:${host}`, SITE), size: (bytes) => spendTransfer(userId, bytes) });
/** The name of the file in a link. A stray "%" is allowed in an address and cannot be decoded. */
function fileName({ pathname, hostname }: URL): string {
  const last = pathname.split('/').at(-1) ?? '';
  let name = last;
  try { name = decodeURIComponent(last); } catch { /* as it is written */ }
  return name.replace(/\.pdf$/i, '') || hostname;
}

/** Reads the PDF behind a link, once. Its text, figures and address are kept. The file is not. */
export async function addFromLink(input: { userId: string; url: string; instrumentId: string | null }): Promise<FilingSummary> {
  const { userId, instrumentId } = input, address = checkAddress(input.url);
  const already = await db.filing.findFirst({ where: { ownerUserId: userId, sourceUrl: address.href, status: 'INDEXED' }, orderBy: { createdAt: 'desc' } });
  if (already) return toFilingSummary(already);
  await assertKnownCompany(instrumentId);
  await assertRoomForUpload(userId);
  await assertTransferLeft(userId, 1);
  const { bytes, url } = await fetchFor(userId, address.href);
  return ingestUpload({ userId, instrumentId, title: fileName(address), bytes, sourceUrl: url });
}

/** For checking figures against the page they came from, the file itself is needed. It is fetched again and then kept until the document is deleted. */
export async function keepFile(userId: string, filing: Pick<Filing, 'id' | 'sourceUrl' | 'contentHash'>): Promise<string> {
  if (!filing.sourceUrl) throw missing();
  const { bytes } = await fetchFor(userId, filing.sourceUrl);
  if (hashOf(bytes) !== filing.contentHash) throw new AppError('CONFLICT', 'The document at this link has changed since we read it. Delete it here and add the link again, or upload the file.');
  const storageKey = `uploads/${userId}/${filing.contentHash}.pdf`;
  await documentStorage().put(storageKey, bytes, 'application/pdf');
  const { count } = await db.filing.updateMany({ where: { id: filing.id, ownerUserId: userId }, data: { storageKey } });
  // Deleted while we fetched it. Nobody would find the copy again.
  if (!count) { await documentStorage().delete(storageKey); throw missing(); }
  return storageKey;
}

type Row = Prisma.FilingGetPayload<{ include: { instrument: { select: { id: true; name: true } } } }>;
/** Documents from before this was kept get it the first time they are opened. */
async function openingFor(row: Row): Promise<Opening> {
  const kept = openingSchema.safeParse(row.opening);
  if (kept.success) return kept.data;
  const parts = await db.documentChunk.findMany({ where: { filingId: row.id }, orderBy: { ordinal: 'asc' }, select: { page: true, section: true, text: true } });
  const opening = openingOf(typeOf(row.type), parts);
  await db.filing.updateMany({ where: { id: row.id, createdAt: row.createdAt }, data: { opening } });
  return opening;
}

const COUNT = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
function offer(company: string | null, all: readonly { type: string; periodEnd: Date | null; filedAt: Date | null }[]): string | null {
  if (!company || new Set(all.flatMap((d) => day(d.periodEnd ?? d.filedAt) ?? [])).size < 2) return null;
  return `You have ${COUNT[all.length - 2] ?? all.length} ${all.every((d) => d.type === 'TRANSCRIPT') ? 'calls' : 'documents'} of ${company.replace(/\s+(?:Limited|Ltd\.?|Inc\.?|Corporation|PLC)$/i, '')}`;
}

export async function getDocument(userId: string, id: string): Promise<DocumentView> {
  const row = await db.filing.findFirst({ where: { id, ownerUserId: userId, status: 'INDEXED' }, include: { instrument: { select: { id: true, name: true } } } });
  if (!row) throw missing();
  const same = sameCompany(row, userId);
  const [opening, all, siblings] = await Promise.all([
    openingFor(row),
    same ? db.filing.findMany({ where: same, select: { type: true, periodEnd: true, filedAt: true } }) : [],
    same && row.type !== 'OTHER' ? db.filing.findMany({ where: { ...same, type: row.type, id: { not: id } }, orderBy: [{ periodEnd: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }], take: 4, select: { id: true, title: true, periodEnd: true } }) : [],
  ]);
  return {
    id, title: row.title, type: typeOf(row.type), company: row.instrument ? { id: row.instrument.id, name: displayName(row.instrument.name) } : row.companyName ? { id: null, name: row.companyName } : null,
    periodEnd: day(row.periodEnd), date: day(row.filedAt), sourceUrl: row.sourceUrl, hasFile: row.storageKey !== null, opening, compare: offer(row.instrument ? displayName(row.instrument.name) : row.companyName, all), siblings: siblings.map((s) => ({ ...s, periodEnd: day(s.periodEnd) })),
  };
}

export async function changeDocument(userId: string, id: string, change: DocumentChange): Promise<DocumentView> {
  const row = await db.filing.findFirst({ where: { id, ownerUserId: userId, status: 'INDEXED' }, select: { instrumentId: true, type: true } });
  if (!row) throw missing();
  const { title, type, instrumentId, companyName, periodEnd, date } = change;
  if (instrumentId !== undefined && instrumentId !== row.instrumentId) {
    // Its figures are in use on the charts of the old company.
    const { figuresInUse } = await import('@/server/reports');
    if (await figuresInUse(userId, id)) throw new AppError('CONFLICT', 'You use figures from this document for its company. Take them out of use first, then change the company.');
    await assertKnownCompany(instrumentId);
  }
  await db.filing.updateMany({ where: { id, ownerUserId: userId }, data: {
    ...(title === undefined ? {} : { title }), ...(instrumentId === undefined ? {} : { instrumentId }), ...(companyName === undefined ? {} : { companyName: companyName || null }),
    ...(periodEnd === undefined ? {} : { periodEnd: toDate(periodEnd) }), ...(date === undefined ? {} : { filedAt: toDate(date) }),
    // What is shown first depends on the kind.
    ...(type === undefined || type === row.type ? {} : { type, opening: Prisma.DbNull }),
  } });
  return getDocument(userId, id);
}

/** The documents a question goes to, oldest first. Only the person's own, and only when all of them are there. */
export async function documentsToAsk(userId: string, ids: readonly string[]): Promise<AskedDocument[]> {
  if (!ids.length) return [];
  const [rows, sizes] = await Promise.all([
    db.filing.findMany({ where: { id: { in: [...ids] }, ownerUserId: userId, status: 'INDEXED' }, include: { instrument: { select: { name: true } } } }),
    db.documentChunk.groupBy({ by: ['filingId'], where: { filingId: { in: [...ids] } }, _sum: { tokenCount: true } }),
  ]);
  const tokens = new Map(sizes.map((s) => [s.filingId, s._sum.tokenCount ?? 0]));
  if (rows.length !== new Set(ids).size) throw new AppError('NOT_FOUND', 'One of the documents you asked about is no longer there. Take it off the question and ask again.');
  return rows.map((r) => ({ id: r.id, title: r.title, type: typeOf(r.type), instrumentId: r.instrumentId, companyName: r.instrument ? displayName(r.instrument.name) : r.companyName, periodEnd: day(r.periodEnd), date: day(r.filedAt), tokens: tokens.get(r.id) ?? 0 }))
    .sort((a, b) => (a.periodEnd ?? a.date ?? '').localeCompare(b.periodEnd ?? b.date ?? ''));
}
