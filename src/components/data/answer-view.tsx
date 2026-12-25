import { Fragment } from 'react';
import type { Answer, Citation } from '@/contracts';
import { explainFirst } from '@/lib/glossary';
import { readableText } from '@/lib/text';
import { cn } from '@/lib/utils';
import { Explained } from './explained';
import { AiDisclosure, DataGapNote } from './notes';
import { CitationMark } from './citation-mark';

export interface AnswerViewProps {
  answer: Answer;
  citations: readonly Citation[];
  /** policy AI_DISCLOSURE, or message.disclosure. */
  disclosure: string;
  outcome?: 'VERIFIED' | 'TRIMMED' | 'DECLINED' | 'FACTS_ONLY';
  /** Heading level of section titles. */
  headingLevel?: 2 | 3 | 4;
  /** Explain each term where it first appears. */
  plainWords?: boolean;
  className?: string;
}
const OUTCOME_NOTE = {
  VERIFIED: null,
  // The answer's own notes say it when much is gone. Said twice, it looks broken.
  TRIMMED: null,
  DECLINED: 'We did not answer this as asked.',
  FACTS_ONLY: 'AI writing is not available, so these are facts and passages only.',
} as const;

/** A validated answer with numbered sources. Numbering follows order of first appearance. */
export function AnswerView({ answer, citations, disclosure, outcome, headingLevel = 3, plainWords = false, className }: AnswerViewProps) {
  const byId = new Map(citations.map((c) => [c.id, c]));
  const used = [answer.headlineCitationIds, ...answer.sections.flatMap((s) => s.blocks.map((b) => b.citationIds))].flat();
  const order = new Map([...new Set(used)].filter((id) => byId.has(id)).map((id, i) => [id, i + 1]));
  const marks = (ids: readonly string[]) => ids.map((id) => {
    const citation = byId.get(id);
    const n = order.get(id);
    return citation && n ? <Fragment key={id}> <CitationMark citation={citation} n={n} /></Fragment> : null;
  });
  const texts = [answer.headline, ...answer.sections.flatMap((s) => s.blocks.map((b) => readableText(b.text)))];
  const explained = plainWords ? explainFirst(texts) : texts.map((text) => [{ text }]);
  // Where each section's blocks start in that list.
  const starts = answer.sections.map((_, i) => 1 + answer.sections.slice(0, i).reduce((n, s) => n + s.blocks.length, 0));
  const Heading = `h${headingLevel}` as const;
  const note = outcome ? OUTCOME_NOTE[outcome] : null;
  return (
    <div className={cn('min-w-0 space-y-4 break-words', className)}>
      <p className="text-lg leading-relaxed"><Explained parts={explained[0]} />{marks(answer.headlineCitationIds)}</p>
      {note ? <p className="text-sm text-ink-soft">{note}</p> : null}
      {answer.sections.map((section, si) => (
        <section key={section.title} className="space-y-2">
          <Heading className="text-lg">{section.title}</Heading>
          {section.blocks.map((block, i) => <p key={i} className="leading-relaxed"><Explained parts={explained[starts[si] + i]} />{marks(block.citationIds)}</p>)}
        </section>
      ))}
      {answer.gaps.length > 0 ? <DataGapNote gaps={answer.gaps} /> : null}
      <AiDisclosure text={disclosure} />
    </div>
  );
}
