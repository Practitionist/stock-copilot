import type { Answer } from '../../contracts/copilot.ts';
import type { Citation } from '../../contracts/common.ts';

type Fact = Extract<Citation, { type: 'fact' }>;
type Passage = Extract<Citation, { type: 'passage' }>;
export interface FactRow { measure: string; cells: Record<string, Fact> }
export interface FactsSection { title: string; periods: string[]; rows: FactRow[]; passages: { citation: Passage; quote: string }[]; /** Anything that did not fit the two shapes above, shown as it came. */ other: Answer['sections'][number]['blocks'] }

/**
 * Makes each source open the very words the answer shows. Answers saved before the two were tied together
 * can hold another part of the passage, so what the reader saw decides.
 */
export function alignQuotes(answer: Pick<Answer, 'sections'>, citations: readonly Citation[]): Citation[] {
  const shown = new Map(answer.sections.flatMap((s) => s.blocks).flatMap((b) => { const q = b.citationIds.length === 1 ? /: "([\s\S]+)"$/.exec(b.text)?.[1] : undefined; return q ? [[b.citationIds[0], q] as const] : []; }));
  return citations.map((c) => {
    const quote = shown.get(c.id);
    if (c.type !== 'passage' || !quote || quote === c.quote) return c;
    return { ...c, quote, context: c.context?.includes(quote) ? c.context : undefined, marks: undefined };
  });
}

/**
 * Lays a facts-only answer out as a table and quotes. Labels look like "Name: Measure, year to 31 March 2026".
 * A label that does not match is kept as plain text, so nothing is ever lost.
 */
export function arrangeFacts(answer: Pick<Answer, 'sections'>, citations: readonly Citation[]): FactsSection[] {
  const byId = new Map(citations.map((c) => [c.id, c]));
  return answer.sections.map((s) => {
    const out: FactsSection = { title: s.title, periods: [], rows: [], passages: [], other: [] };
    for (const block of s.blocks) {
      const c = block.citationIds.length === 1 ? byId.get(block.citationIds[0]) : undefined;
      if (c?.type === 'passage') {
        const quote = /: "([\s\S]+)"$/.exec(block.text)?.[1];
        if (quote) { out.passages.push({ citation: c, quote }); continue; }
      }
      const found = c?.type === 'fact' ? /^(.*), ((?:year|quarter) to .+)$/.exec(c.label) : null;
      if (c?.type === 'fact' && found) {
        const company = s.title.replace(/^.*?: /, '');
        const measure = found[1].startsWith(`${company}: `) ? found[1].slice(company.length + 2) : found[1];
        const period = found[2][0].toUpperCase() + found[2].slice(1);
        if (!out.periods.includes(period)) out.periods.push(period);
        const row = out.rows.find((r) => r.measure === measure) ?? (out.rows.push({ measure, cells: {} }), out.rows.at(-1)!);
        row.cells[period] = c;
        continue;
      }
      out.other.push(block);
    }
    return out;
  });
}

/** Figures on one side, words from filings and anything else on the other. A section with both appears in both. */
export function splitFacts(answer: Pick<Answer, 'sections'>, citations: readonly Citation[]): { figures: Answer['sections']; words: Answer['sections'] } {
  const facts = new Set(citations.flatMap((c) => (c.type === 'fact' ? [c.id] : [])));
  // Our own words introduce the figures after them, such as why a debt ratio says little about a bank. They stay together.
  const told = answer.sections.findIndex((s) => s.blocks.some((b) => !b.citationIds.length));
  const part = (figure: boolean) => answer.sections.flatMap((s, i) => {
    if (told >= 0 && i >= told) return figure ? [] : [s];
    const blocks = s.blocks.filter((b) => (b.citationIds.length > 0 && b.citationIds.every((id) => facts.has(id))) === figure);
    return blocks.length ? [{ ...s, blocks }] : [];
  });
  return { figures: part(true), words: part(false) };
}
