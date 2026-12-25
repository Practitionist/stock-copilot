import type { MessageContent } from '../../contracts/copilot.ts';
import { sourceLabel } from '../../lib/source-label.ts';
import { isReframeNote, isSideNote } from '../../server/ai/policy/notes.ts';
import { readableQuote, readableText } from '../../lib/text.ts';

export type AnswerMessage = Extract<MessageContent, { type: 'answer' }>;

/** Same numbering as AnswerView: order of first appearance, unknown ids dropped. */
export function sourceNumbers(message: Pick<AnswerMessage, 'answer' | 'citations'>): Map<string, number> {
  const known = new Set(message.citations.map((c) => c.id));
  const used = [message.answer.headlineCitationIds, ...message.answer.sections.flatMap((s) => s.blocks.map((b) => b.citationIds))].flat();
  return new Map([...new Set(used)].filter((id) => known.has(id)).map((id, i) => [id, i + 1]));
}

/** What belongs above an answer, and what is really missing from it. Both are stored together in `gaps`. */
export function splitGaps({ answer, outcome }: Pick<AnswerMessage, 'answer' | 'outcome'>): { reframeNote: string | null; reason: string | null; notes: string[]; gaps: string[] } {
  const gaps = answer.gaps.filter((g) => !isReframeNote(g) && !isSideNote(g));
  // For a facts-only answer the first gap is the reason AI did not write it.
  const reason = outcome === 'FACTS_ONLY' ? gaps[0] ?? null : null;
  return { reframeNote: answer.gaps.find(isReframeNote) ?? null, reason, notes: answer.gaps.filter(isSideNote), gaps: reason ? gaps.slice(1) : gaps };
}

/** Plain text for the clipboard. The sources and the disclosure always travel with the answer. */
export function answerToText(message: AnswerMessage, question?: string): string {
  const numbers = sourceNumbers(message);
  const marks = (ids: readonly string[]) => ids.flatMap((id) => (numbers.has(id) ? [`[${numbers.get(id)}]`] : [])).join('');
  const line = (text: string, ids: readonly string[]) => [text, marks(ids)].filter(Boolean).join(' ');
  const { answer, citations, disclosure, outcome } = message;
  const { reframeNote, reason, notes, gaps } = splitGaps(message);
  const out: string[] = [];
  if (question) out.push(`Question: ${question}`, '');
  // The opening line of a facts-only answer only says what follows, so no source belongs to it.
  out.push(line(answer.headline, outcome === 'FACTS_ONLY' ? [] : answer.headlineCitationIds));
  for (const note of [reframeNote, reason]) if (note) out.push('', note);
  for (const s of answer.sections) out.push('', s.title, ...s.blocks.map((b) => line(readableText(b.text), b.citationIds)));
  if (notes.length) out.push('', ...notes);
  if (gaps.length) out.push('', 'What we could not find', ...gaps.map((g) => `- ${g}`));
  const cited = citations.filter((c) => numbers.has(c.id)).sort((a, b) => numbers.get(a.id)! - numbers.get(b.id)!);
  if (cited.length) {
    out.push('', 'Sources', ...cited.map((c) => {
      const what = c.type === 'fact' ? `${c.label}: ${c.display}` : `${c.filingTitle}${c.page === null ? '' : `, page ${c.page}`}: "${readableQuote(c.quote)}"`;
      return `[${numbers.get(c.id)}] ${what} (${sourceLabel(c.provenance.source)}, as of ${c.provenance.asOf.slice(0, 10)})${c.provenance.sourceUrl ? ` ${c.provenance.sourceUrl}` : ''}`;
    }));
  }
  return [...out, '', disclosure].join('\n');
}
