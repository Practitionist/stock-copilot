import 'server-only';
import type { BoardPassage } from '@/contracts';
import { locate } from '@/server/ai/evidence/sentences';
import { REMOVED_MARK } from '@/server/ai/evidence/untrusted';
import { db } from '@/server/db';
import { visibleFiling } from '@/server/filings/list';
import { AppError } from '@/server/lib/errors';
import { passageText } from './resolve';

export interface QuoteRef { chunkId: string; quote: string }
/** Finds where exact words stand in a document this person may read. Null when they are not there. */
export async function locateQuotes(refs: readonly QuoteRef[], viewerId: string): Promise<(BoardPassage | null)[]> {
  // Two filings are compared sentence by sentence under ids such as "chunk#a1"; the words are in the chunk itself.
  const plain = refs.map((r) => ({ ...r, chunkId: r.chunkId.split('#')[0] }));
  const rows = plain.length ? await db.documentChunk.findMany({ where: { id: { in: plain.map((r) => r.chunkId) }, filing: visibleFiling(viewerId) }, select: { id: true, text: true } }) : [];
  return plain.map(({ chunkId, quote }) => {
    const row = rows.find((r) => r.id === chunkId);
    if (!row || quote.includes(REMOVED_MARK)) return null;
    const text = passageText(row.text), at = locate(text, quote);
    return at ? { chunkId, ...at, of: text.length } : null;
  });
}

/** The sources a person picks from one of their own answers. */
export async function quotesOfRun(userId: string, runId: string, citationIds: readonly string[]): Promise<BoardPassage[]> {
  const run = await db.aiRun.findFirst({ where: { id: runId, userId }, select: { evidence: true, output: true } });
  const evidence = (run?.evidence ?? {}) as { passages?: { id?: string; chunkId?: string }[] };
  const answer = (run?.output ?? {}) as { message?: { citations?: { type?: string; id?: string; quote?: string }[] } };
  const refs = citationIds.flatMap((id): QuoteRef[] => {
    const chunkId = evidence.passages?.find((p) => p.id === id)?.chunkId;
    const quote = answer.message?.citations?.find((c) => c.type === 'passage' && c.id === id)?.quote;
    return chunkId && quote ? [{ chunkId, quote }] : [];
  });
  const found = (await locateQuotes(refs, userId)).filter((p) => p !== null);
  if (found.length < citationIds.length) throw new AppError('NOT_FOUND', 'We could not find those words in a document you can read.');
  return found;
}
