import type { MessageContent } from '../../contracts/copilot.ts';
import { sourceLabel } from '../../lib/source-label.ts';
import { readableQuote, readableText } from '../../lib/text.ts';

export type AnswerMessage = Extract<MessageContent, { type: 'answer' }>;

/** Same numbering as AnswerView: order of first appearance, unknown ids dropped. */
export function sourceNumbers(message: Pick<AnswerMessage, 'answer' | 'citations'>): Map<string, number> {
  const known = new Set(message.citations.map((c) => c.id));
  const used = [message.answer.headlineCitationIds, ...message.answer.sections.flatMap((s) => s.blocks.map((b) => b.citationIds))].flat();
  return new Map([...new Set(used)].filter((id) => known.has(id)).map((id, i) => [id, i + 1]));
}

/** Plain text for the clipboard. The sources and the disclosure always travel with the answer. */
export function answerToText(message: AnswerMessage, question?: string): string {
  const numbers = sourceNumbers(message);
  const marks = (ids: readonly string[]) => ids.flatMap((id) => (numbers.has(id) ? [`[${numbers.get(id)}]`] : [])).join('');
  const line = (text: string, ids: readonly string[]) => [text, marks(ids)].filter(Boolean).join(' ');
  const { answer, citations, disclosure } = message;
  const out: string[] = [];
  if (question) out.push(`Question: ${question}`, '');
  out.push(line(answer.headline, answer.headlineCitationIds));
  for (const s of answer.sections) out.push('', s.title, ...s.blocks.map((b) => line(readableText(b.text), b.citationIds)));
  if (answer.gaps.length) out.push('', 'What we could not find', ...answer.gaps.map((g) => `- ${g}`));
  const cited = citations.filter((c) => numbers.has(c.id)).sort((a, b) => numbers.get(a.id)! - numbers.get(b.id)!);
  if (cited.length) {
    out.push('', 'Sources', ...cited.map((c) => {
      const what = c.type === 'fact' ? `${c.label}: ${c.display}` : `${c.filingTitle}${c.page === null ? '' : `, page ${c.page}`}: "${readableQuote(c.quote)}"`;
      return `[${numbers.get(c.id)}] ${what} (${sourceLabel(c.provenance.source)}, as of ${c.provenance.asOf.slice(0, 10)})${c.provenance.sourceUrl ? ` ${c.provenance.sourceUrl}` : ''}`;
    }));
  }
  return [...out, '', disclosure].join('\n');
}
