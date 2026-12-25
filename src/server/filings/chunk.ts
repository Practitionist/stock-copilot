/** Splits a document into passages of about 700 tokens that stay inside one section and one page. Pure. */
export interface Block { kind: 'text' | 'row'; text: string; table?: number; page?: number; section?: string }
export interface Chunk { ordinal: number; page: number | null; section: string | null; text: string; tokenCount: number }

export const TARGET_TOKENS = 700;
const OVERLAP_TOKENS = 80;
/** About four characters a token in English prose; only used to size passages, never for billing. */
export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

const ITEM = /^(?:part\s+([ivx]+)\s*[,.:\-–—]*\s*)?item\s+(\d{1,2}(?:\.\d{2})?[A-C]?)\s*[.:\-–—|]*\s*(.*)$/i;
const PART = /^part\s+([ivx]+)\b[\s.,:\-–—]*(.{0,80})$/i;
/** "Risk Factors 12" or "Risk Factors 9-31": a table-of-contents line. */
const endsWithPageNumber = (s: string) => /(?:\s|\||\.)\d{1,3}(?:\s*[-–,]\s*\d{1,3})*$/.test(s);
/** Annual reports number their items straight through the parts, so from item 5 on the number fixes the part. */
const partOf = (item: string): string | null => { const n = parseInt(item, 10); return item.includes('.') || n < 5 ? null : n < 10 ? 'II' : n < 15 ? 'III' : 'IV'; };

const plain = (block: Block) => block.text.replace(/\s*\|\s*/g, ' ').trim();
interface Heading { part: string | null; item: string; title: string }
function headingOf(text: string): Heading | null {
  const m = text.length <= 200 ? ITEM.exec(text) : null;
  // "Item 7 of this report" inside a sentence is not a heading: a title starts with a capital or is empty.
  if (!m || (m[3] && endsWithPageNumber(text)) || !/^([A-Z“"’([]|$)/.test(m[3])) return null;
  return { part: m[1]?.toUpperCase() ?? null, item: m[2].toUpperCase(), title: m[3].replace(/[.\s]+$/, '') };
}

/**
 * Labels each block with the SEC "Item" heading above it. Table-of-contents lines end in a page number and are
 * ignored. Some filers repeat a bare "Item 1A" at the top of every page; those reuse the item's real title.
 */
export function markSections(blocks: Block[]): Block[] {
  const titles = new Map<string, string>();
  const eachHeading = (visit: (block: Block, heading: Heading | null, part: string | null, index: number) => void) => {
    let part: string | null = null;
    blocks.forEach((block, i) => {
      const text = plain(block);
      const partMatch = PART.exec(text);
      if (partMatch && !/\bitem\b/i.test(text) && !endsWithPageNumber(text)) part = partMatch[1].toUpperCase();
      const heading = headingOf(text);
      if (heading) part = partOf(heading.item) ?? heading.part ?? part;
      visit(block, heading, part, i);
    });
  };
  eachHeading((_b, h, part) => { if (h?.title && !titles.has(`${part}|${h.item}`)) titles.set(`${part}|${h.item}`, h.title); });

  const out: Block[] = [];
  let section: string | undefined;
  eachHeading((block, h, part, i) => {
    if (h) {
      const key = `${part}|${h.item}`;
      const next = blocks[i + 1];
      // No titled heading anywhere: the short line right after the first bare one is its title.
      if (!titles.has(key)) titles.set(key, next && next.kind === 'text' && next.text.length <= 150 && !headingOf(plain(next)) && !PART.test(next.text) ? next.text.replace(/[.\s]+$/, '') : '');
      const title = titles.get(key);
      section = `${part && !h.item.includes('.') ? `Part ${part}, ` : ''}Item ${h.item}${title ? `. ${title}` : ''}`.slice(0, 200);
    }
    out.push(section ? { ...block, section } : block);
  });
  return out;
}

function splitLong(text: string, target: number): string[] {
  const max = target * 4;
  if (text.length <= max) return [text];
  const pieces: string[] = [];
  let current = '';
  for (const sentence of text.split(/(?<=[.!?;])\s+/)) {
    // One "sentence" longer than a passage (a run-on list) is cut at spaces.
    for (const part of sentence.length <= max ? [sentence] : (sentence.match(new RegExp(`.{1,${max}}(?:\\s|$)|.{1,${max}}`, 'gs')) ?? [])) {
      if (current && current.length + part.length + 1 > max) { pieces.push(current); current = ''; }
      current = current ? `${current} ${part.trim()}` : part.trim();
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

export function chunkBlocks(blocks: Block[], target = TARGET_TOKENS): Chunk[] {
  const chunks: Chunk[] = [];
  let held: Block[] = [];
  let fresh = 0; // blocks added since the last passage was written (the rest are overlap)
  let header: { table: number | undefined; rows: Block[] } = { table: undefined, rows: [] };
  const size = () => held.reduce((n, b) => n + estimateTokens(b.text) + 1, 0);

  const write = () => {
    if (fresh === 0) return;
    const text = held.map((b) => b.text).join('\n');
    chunks.push({ ordinal: chunks.length, page: held[0].page ?? null, section: held[0].section ?? null, text, tokenCount: estimateTokens(text) });
    fresh = 0;
  };
  /** What the next passage repeats: a table's heading rows, or the last sentence or two of prose. */
  const overlap = (next: Block): Block[] => {
    if (next.kind === 'row') return header.table === next.table && !header.rows.includes(next) ? header.rows : [];
    const last = held.at(-1);
    if (!last || last.kind === 'row') return [];
    let tail = '';
    for (const s of last.text.split(/(?<=[.!?])\s+/).reverse()) { if (estimateTokens(`${s} ${tail}`) > OVERLAP_TOKENS) break; tail = tail ? `${s} ${tail}` : s; }
    return tail ? [{ ...last, text: tail }] : [];
  };

  for (const original of blocks) {
    // A table row is never split, even when it is longer than the target.
    const parts = original.kind === 'row' ? [original] : splitLong(original.text, target).map((text) => ({ ...original, text }));
    for (const block of parts) {
      if (block.kind === 'row') {
        if (header.table !== block.table) header = { table: block.table, rows: [] };
        if (header.rows.length < 2 && estimateTokens([...header.rows, block].map((r) => r.text).join(' ')) <= OVERLAP_TOKENS) header.rows.push(block);
      }
      const first = held[0];
      if (first && (first.section !== block.section || first.page !== block.page)) { write(); held = []; }
      else if (fresh > 0 && size() + estimateTokens(block.text) > target) { const repeat = overlap(block); write(); held = [...repeat]; }
      held.push(block);
      fresh += 1;
    }
  }
  write();
  return chunks;
}
