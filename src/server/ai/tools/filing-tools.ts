import { z } from 'zod';
import type { FilingSummary, Passage } from '../../../contracts/index.ts';
import { diffFilings } from '../diff/filing-diff.ts';
import { longDate } from '../evidence/format.ts';
import { quoteLabel } from '../evidence/ledger.ts';
import { safeLabel } from '../evidence/untrusted.ts';
import { defineTool, instrumentOrThrow, type ToolContext } from './registry.ts';

const id = z.string().min(1).max(40);
/** Looks up whose documents these are, so the checker knows the names. */
export async function registerCompanies(ctx: Pick<ToolContext, 'deps' | 'ledger'>, passages: readonly Passage[]): Promise<void> {
  const unknown = [...new Set(passages.flatMap((p) => p.instrumentId ?? []))].filter((i) => !ctx.ledger.companies.has(i));
  for (const instrument of await Promise.all(unknown.map((i) => ctx.deps.market.getInstrument(i)))) if (instrument) ctx.ledger.addCompany(instrument);
}
/** The model has to know whose document it is reading. */
const owner = (ctx: ToolContext, p: Passage) => (p.instrumentId ? ctx.ledger.companies.get(p.instrumentId)?.name ?? p.instrumentId : 'your upload, not tied to a company');

const searchFilings = defineTool({
  name: 'searchFilings', scope: 'public', timeoutMs: 10_000, maxChars: 13_500,
  description: 'Search the text of annual reports, results and other filings. Returns passages with citable ids. Use plain words that would appear in the document.',
  inputSchema: z.object({ query: z.string().min(2).max(200), instrumentIds: z.array(id).max(5).optional(), filingIds: z.array(z.string().max(64)).max(5).optional(), limit: z.number().int().min(1).max(8).default(5) }),
  async execute(input, ctx) {
    // viewerId is the session user: another person's upload can never come back.
    const own = ctx.documents ?? [], elsewhere = input.instrumentIds?.some((i) => !own.some((d) => d.instrumentId === i));
    const inside = own.length && !input.filingIds?.length && !elsewhere ? { filingIds: own.map((d) => d.id), instrumentIds: undefined } : {};
    const hits = await ctx.deps.filings.search({ ...input, ...inside, viewerId: ctx.userId, allowEmbedding: ctx.allowEmbedding });
    if (!hits.length) return 'No filing text matches this search.';
    ctx.onProgress('reading', `Reading ${quoteLabel(hits[0])}`);
    await registerCompanies(ctx, hits);
    return hits.flatMap((h) => { const p = ctx.ledger.addPassage(h); return p ? [`From ${owner(ctx, h)}:\n${ctx.ledger.passageBlock(p)}`] : []; }).join('\n') || 'No readable text was found.';
  },
});

/** The two latest filings of the same type, newest first. */
export function pickComparable(filings: readonly FilingSummary[]): [FilingSummary, FilingSummary] | null {
  const ready = filings.filter((f) => f.status === 'INDEXED' || f.status === 'PARSED').sort((a, b) => (b.periodEnd ?? b.filedAt ?? '').localeCompare(a.periodEnd ?? a.filedAt ?? ''));
  for (const newer of ready) {
    const older = ready.find((f) => f.id !== newer.id && f.type === newer.type && (f.form ?? '') === (newer.form ?? '') && (f.periodEnd ?? f.filedAt) !== (newer.periodEnd ?? newer.filedAt));
    if (older) return [newer, older];
  }
  return null;
}

const sentencePassage = (chunks: ReadonlyMap<string, Passage>, chunkId: string, text: string, tag: string): Passage | null => {
  const chunk = chunks.get(chunkId);
  return chunk ? { ...chunk, chunkId: `${chunkId}#${tag}`, text } : null;
};

const diffTool = defineTool({
  name: 'diffFilings', scope: 'public', timeoutMs: 15_000, maxChars: 13_500,
  description: 'Sentences that were added, removed or changed between two filings of one company, found by code. Leave the filing ids out to compare the two latest of the same type.',
  inputSchema: z.object({ instrumentId: id, newerFilingId: z.string().max(64).optional(), olderFilingId: z.string().max(64).optional() }),
  async execute(input, ctx) {
    const instrument = await instrumentOrThrow(ctx, input.instrumentId);
    const filings = await ctx.deps.filings.listFilings(instrument.id, ctx.userId);
    const newer = filings.find((f) => f.id === input.newerFilingId);
    const older = filings.find((f) => f.id === input.olderFilingId);
    const pair = newer && older ? ([newer, older] as const) : pickComparable(filings);
    if (!pair) return 'There are not two comparable filings for this company yet.';
    ctx.ledger.addCompany(instrument);
    ctx.onProgress('reading', `Comparing two filings from ${safeLabel(instrument.name, 60)}`);
    const [after, before] = await Promise.all(pair.map((f) => ctx.deps.filings.getChunks(f.id, ctx.userId)));
    const diff = diffFilings(before, after);
    const chunks = new Map([...before, ...after].map((c) => [c.chunkId, c]));
    const out = [`Newer: ${safeLabel(pair[0].title)} (${pair[0].periodEnd ? longDate(pair[0].periodEnd) : 'date unknown'}). Older: ${safeLabel(pair[1].title)}.`, `Added ${diff.totals.added}, removed ${diff.totals.removed}, changed ${diff.totals.changed} sentences. Longest ones first.`];
    const show = (label: string, chunkId: string, text: string, tag: string) => {
      const p = sentencePassage(chunks, chunkId, text, tag);
      const stored = p && ctx.ledger.addPassage(p);
      if (stored) out.push(`${label}\n${ctx.ledger.passageBlock(stored)}`);
    };
    const longest = <T,>(items: T[], len: (t: T) => number, n: number) => items.sort((a, b) => len(b) - len(a)).slice(0, n);
    longest(diff.sections.flatMap((s) => s.changed), (c) => c.after.text.length, 6).forEach((c, i) => { show('CHANGED, before:', c.before.chunkId, c.before.text, `cb${i}`); show('CHANGED, after:', c.after.chunkId, c.after.text, `ca${i}`); });
    longest(diff.sections.flatMap((s) => s.added), (s) => s.text.length, 6).forEach((s, i) => show('ADDED:', s.chunkId, s.text, `a${i}`));
    longest(diff.sections.flatMap((s) => s.removed), (s) => s.text.length, 6).forEach((s, i) => show('REMOVED:', s.chunkId, s.text, `r${i}`));
    return out.join('\n');
  },
});

export const filingTools = [searchFilings, diffTool];
