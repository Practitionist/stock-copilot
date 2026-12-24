import 'server-only';
import { embed, embedMany } from 'ai';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { log } from '@/server/lib/log';

const DIMENSIONS = 1536; // document_chunks.embedding vector(1536)
const vectorText = (v: number[]) => {
  if (v.length !== DIMENSIONS) throw new Error(`AI_MODEL_EMBEDDING returned ${v.length} dimensions; the database stores ${DIMENSIONS}`);
  return `[${v.join(',')}]`;
};
export function embeddingsConfigured(): boolean {
  const e = env();
  return e.AI_ENABLED && Boolean(e.AI_GATEWAY_API_KEY ?? e.VERCEL_OIDC_TOKEN);
}

type QueryEmbedder = (query: string) => Promise<{ vector: string; model: string } | null>;
let testEmbedder: QueryEmbedder | null = null;
/** Tests only: replaces the AI provider for search queries. */
export function setQueryEmbedderForTests(next: ((query: string) => number[]) | null) {
  testEmbedder = next && (async (query) => ({ vector: vectorText(next(query)), model: env().AI_MODEL_EMBEDDING }));
}

/** Null when embeddings are off or the provider fails: search then uses text matching alone. */
export async function embedQuery(query: string): Promise<{ vector: string; model: string } | null> {
  if (testEmbedder) return testEmbedder(query);
  if (!embeddingsConfigured()) return null;
  const model = env().AI_MODEL_EMBEDDING;
  try {
    const { embedding } = await embed({ model, value: query, abortSignal: AbortSignal.timeout(5_000), maxRetries: 1 });
    return { vector: vectorText(embedding), model };
  } catch (error) {
    log.warn('embedding.query_failed', { name: error instanceof Error ? error.name : 'unknown' });
    return null;
  }
}

/**
 * Embeds passages that have none, or were embedded by another model. A user's upload is sent to the AI
 * provider only while their latest AI_PROCESSING consent is granted.
 */
export async function embedPendingChunks(limit = 500): Promise<{ embedded: number; tokens: number; reason: string | null }> {
  if (!embeddingsConfigured()) return { embedded: 0, tokens: 0, reason: 'No AI key is configured, so search uses text matching only.' };
  const model = env().AI_MODEL_EMBEDDING;
  const chunks = await db.$queryRaw<{ id: string; text: string }[]>`
    SELECT c.id, concat_ws(E'\n', c.section, c.text) AS text FROM document_chunks c JOIN filings f ON f.id = c.filing_id
    WHERE f.status = 'INDEXED' AND (c.embedding IS NULL OR c.embedding_model IS DISTINCT FROM ${model})
      AND (f.owner_user_id IS NULL OR (SELECT r.granted FROM consent_records r WHERE r.user_id = f.owner_user_id AND r.purpose = 'AI_PROCESSING' ORDER BY r.created_at DESC LIMIT 1) IS TRUE)
    ORDER BY f.filed_at DESC NULLS LAST, c.filing_id, c.ordinal LIMIT ${limit}`;
  if (chunks.length === 0) return { embedded: 0, tokens: 0, reason: null };
  const { embeddings, usage } = await embedMany({ model, values: chunks.map((c) => c.text), maxParallelCalls: 2 });
  const rows = chunks.map((c, i) => ({ id: c.id, e: vectorText(embeddings[i]) }));
  await db.$executeRaw`
    UPDATE document_chunks c SET embedding = r.e::vector, embedding_model = ${model}
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(id text, e text) WHERE c.id = r.id`;
  return { embedded: rows.length, tokens: usage.tokens, reason: null };
}
