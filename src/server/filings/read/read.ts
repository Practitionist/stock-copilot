import { chunkBlocks, type Block, type Chunk } from '../chunk.ts';
import { joinLines, withoutRepeats, type PageLines } from './lines.ts';
import { recognise, type Details, type Origin } from './recognise.ts';
import { speeches } from './speakers.ts';

/** A passage is shown to the AI up to 1,600 characters, so a longer one would hide its end. */
const PASSAGE_TOKENS = 380;
/** From the lines of each page to passages. In a transcript each passage holds the words of one person, who is named in `section`. */
export function readDocument(pages: readonly PageLines[], today: string, origin?: Origin): { details: Details; chunks: Chunk[] } {
  const clean = withoutRepeats(pages), said = speeches(clean);
  const lines = said ?? clean.flatMap((p) => p.lines.map((line) => ({ page: p.page, line, section: null as string | null })));
  const blocks: Block[] = [];
  let group: typeof lines = [];
  const flush = () => { if (group.length) for (const text of joinLines(group.map((l) => l.line))) blocks.push({ kind: 'text', text, page: group[0].page, ...(group[0].section ? { section: group[0].section } : {}) }); group = []; };
  for (const l of lines) { if (group.length && (group[0].page !== l.page || group[0].section !== l.section)) flush(); group.push(l); }
  flush();
  return { details: recognise(pages, today, origin), chunks: chunkBlocks(blocks, PASSAGE_TOKENS) };
}
