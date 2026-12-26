import type { AskedDocument, FilingSummary, Passage } from '../../../contracts/index.ts';
import { CALL, EARLIER_CALL, RESULTS, SLIDES, TRAPPED } from '../../../../tests/fixtures/documents/made-up.ts';
import type { Chunk } from '../../filings/chunk.ts';
import { readDocument } from '../../filings/read/read.ts';
import { titleFor, type Details } from '../../filings/read/recognise.ts';
import type { AiDeps } from '../types.ts';

/** A person's own documents for tests and evals, read by the product's own code. No file and no database. */
export interface TestDocument { asked: AskedDocument; passages: Passage[] }
export function testDocument(id: string, { details: d, chunks }: { details: Details; chunks: readonly Chunk[] }): TestDocument {
  const title = titleFor(d) ?? id, filing: FilingSummary = { id, type: d.type, form: null, title, periodEnd: d.periodEnd, filedAt: d.date, sourceUrl: null, status: 'INDEXED', isUpload: true, companyName: d.company };
  return {
    asked: { id, title, type: d.type, instrumentId: null, companyName: d.company, periodEnd: d.periodEnd, date: d.date, tokens: chunks.reduce((n, c) => n + c.tokenCount, 0) },
    passages: chunks.map((c) => ({ chunkId: `${id}-${c.ordinal}`, instrumentId: null, filing, page: c.page, section: c.section, text: c.text, score: 1, licence: 'USER', source: 'upload' })),
  };
}
const TEXTS: Record<string, string[][]> = { call: CALL, 'earlier-call': EARLIER_CALL, trapped: TRAPPED, results: RESULTS, slides: SLIDES };
export function madeUp(id: string): TestDocument {
  if (!TEXTS[id]) throw new Error(`There is no made-up document "${id}"`);
  return testDocument(id, readDocument(TEXTS[id].map((lines, i) => ({ page: i + 1, lines, wide: id === 'slides' })), '2026-12-25'));
}
/** Finds and reads these documents and nothing else. */
export function withDocuments(filings: AiDeps['filings'], documents: readonly TestDocument[]): AiDeps['filings'] {
  const all = documents.flatMap((d) => d.passages);
  return {
    ...filings,
    getChunks: async (id) => all.filter((p) => p.filing.id === id),
    search: async (input) => {
      if (!input.filingIds) return filings.search(input);
      const words = input.query.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
      return all.filter((p) => input.filingIds!.includes(p.filing.id)).map((p) => ({ p, hits: words.filter((w) => `${p.section} ${p.text}`.toLowerCase().includes(w)).length })).filter((x) => x.hits).sort((a, b) => b.hits - a.hits).slice(0, input.limit ?? 8).map((x) => x.p);
    },
  };
}
