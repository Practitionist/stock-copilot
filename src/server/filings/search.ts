import 'server-only';
import type { FilingService, Passage } from '@/contracts';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { visibleLicences } from '@/server/policy';
import { embedQuery } from './embeddings';
import { toFilingSummary, visibleFiling } from './list';
import { fuseRanks } from './rank';

const CANDIDATES = 60;

/** SQL twin of `visibleFiling`. Every search query must include it. */
function visibleSql(viewerId: string | null): Prisma.Sql {
  return Prisma.sql`f.status = 'INDEXED' AND f.licence::text = ANY(${visibleLicences()}) AND ((f.owner_user_id IS NULL AND f.licence <> 'USER') OR f.owner_user_id = ${viewerId})`;
}

/**
 * Nearest passages by meaning. The vector index filters only after it has picked its nearest neighbours, so a
 * search inside one company could come back empty while other companies' passages are closer. A scoped search
 * therefore compares every passage in scope exactly; only the unscoped search uses the index, and then the
 * viewer's own uploads are still compared exactly, because other people's private files could crowd them out.
 */
async function nearest(q: string, viewerId: string | null, scope: Prisma.Sql | null): Promise<{ id: string }[]> {
  const e = await embedQuery(q);
  if (!e) return [];
  const exact = (where: Prisma.Sql) => Prisma.sql`
    WITH scoped AS MATERIALIZED (
      SELECT c.id, c.embedding FROM document_chunks c JOIN filings f ON f.id = c.filing_id
      WHERE ${where} AND c.embedding IS NOT NULL AND c.embedding_model = ${e.model})
    SELECT id, embedding <=> ${e.vector}::vector AS distance FROM scoped ORDER BY distance, id LIMIT ${CANDIDATES}`;
  if (scope) return db.$queryRaw<{ id: string }[]>(exact(Prisma.sql`${visibleSql(viewerId)} AND ${scope}`));

  type Row = { id: string; distance: number };
  const [, shared] = await db.$transaction([
    db.$executeRaw`SET LOCAL hnsw.ef_search = 400`,
    db.$queryRaw<Row[]>`
      SELECT c.id, c.embedding <=> ${e.vector}::vector AS distance FROM document_chunks c JOIN filings f ON f.id = c.filing_id
      WHERE ${visibleSql(null)} AND c.embedding_model = ${e.model} ORDER BY c.embedding <=> ${e.vector}::vector LIMIT ${CANDIDATES}`,
  ]);
  const own = viewerId ? await db.$queryRaw<Row[]>(exact(Prisma.sql`${visibleSql(viewerId)} AND f.owner_user_id = ${viewerId}`)) : [];
  return [...shared, ...own].sort((a, b) => a.distance - b.distance).slice(0, CANDIDATES);
}

/** Best keyword matches: passages with every word first, then those with most of the different words, then by density. */
const keyword = (q: string, where: Prisma.Sql) => db.$queryRaw<{ id: string }[]>`
  WITH q AS (SELECT websearch_to_tsquery('english', ${q}) AS strict, replace(plainto_tsquery('english', ${q})::text, '&', '|')::tsquery AS loose, tsvector_to_array(to_tsvector('english', ${q})) AS words)
  SELECT c.id FROM document_chunks c JOIN filings f ON f.id = c.filing_id CROSS JOIN q
  WHERE ${where} AND numnode(q.loose) > 0 AND (c.tsv @@ q.strict OR c.tsv @@ q.loose)
  ORDER BY (c.tsv @@ q.strict) DESC, cardinality(ARRAY(SELECT unnest(q.words) INTERSECT SELECT unnest(tsvector_to_array(c.tsv)))) DESC,
    ts_rank_cd(c.tsv, q.loose, 1) DESC, f.filed_at DESC NULLS LAST, c.id LIMIT ${CANDIDATES}`;

export const search: FilingService['search'] = async ({ query, instrumentIds, filingIds, viewerId, limit = 8, allowEmbedding }) => {
  const q = query.trim().slice(0, 500);
  if (!q || instrumentIds?.length === 0 || filingIds?.length === 0) return [];
  const filters = [
    ...(instrumentIds ? [Prisma.sql`f.instrument_id = ANY(${instrumentIds})`] : []),
    ...(filingIds ? [Prisma.sql`f.id = ANY(${filingIds})`] : []),
  ];
  const scope = filters.length > 0 ? Prisma.join(filters, ' AND ') : null;
  const lists = await Promise.all([keyword(q, scope ? Prisma.sql`${visibleSql(viewerId)} AND ${scope}` : visibleSql(viewerId)), allowEmbedding ? nearest(q, viewerId, scope) : []]);

  const top = fuseRanks(lists.map((l) => l.map((r) => r.id))).slice(0, Math.min(Math.max(limit, 1), 50));
  const rows = new Map((await db.documentChunk.findMany({ where: { id: { in: top.map((t) => t.id) }, filing: visibleFiling(viewerId) }, include: { filing: true } })).map((r) => [r.id, r]));
  return top.flatMap(({ id, score }) => { const row = rows.get(id); return row ? [toPassage(row, score)] : []; });
};

type ChunkRow = Prisma.DocumentChunkGetPayload<{ include: { filing: true } }>;
const toPassage = (c: ChunkRow, score: number): Passage => ({ chunkId: c.id, instrumentId: c.filing.instrumentId, filing: toFilingSummary(c.filing), page: c.page, section: c.section, text: c.text, score, licence: c.filing.licence, source: c.filing.source });

export const getChunks: FilingService['getChunks'] = async (filingId, viewerId) => {
  const rows = await db.documentChunk.findMany({ where: { filingId, filing: visibleFiling(viewerId) }, include: { filing: true }, orderBy: { ordinal: 'asc' } });
  return rows.map((r) => toPassage(r, 0));
};
