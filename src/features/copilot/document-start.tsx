import Link from 'next/link';
import { textLink } from '@/components/ui/styles';
import type { DocumentView } from '@/contracts';
import { factsOf } from '@/features/documents/opening-view';
import { FollowUps } from './message';

const TOGETHER = ['How has what they say about margins changed?', 'What did they expect each time, and how did that change?', 'Which subjects are new in the latest one?'];
const WHAT_FOLLOWED = 'What did they say would happen, and what followed?';
/** What was added, and questions it can answer. */
export function DocumentStart({ documents, onPick }: { documents: readonly DocumentView[]; onPick: (question: string) => void }) {
  const one = documents.length === 1 ? documents[0] : null;
  // Several of one company, or one whose company has others among the person's documents.
  const compare = documents.every((d) => d.company?.name === documents[0].company?.name) ? documents.at(-1)?.compare ?? null : null;
  return (
    <div className="space-y-4">
      <ul aria-label="What you ask about" className="divide-y divide-rule border-y border-rule text-sm">
        {documents.map((d) => <li key={d.id} className="py-2.5"><Link href={`/documents/${encodeURIComponent(d.id)}`} className={textLink}>{d.title}</Link><span className="block text-ink-faint">{factsOf(d)}. Not right? Open it to correct this.</span></li>)}
      </ul>
      {compare ? <p className="rounded-lg bg-sunken px-4 py-3 text-sm">{compare}: <button type="button" onClick={() => onPick(WHAT_FOLLOWED)} className={`${textLink} min-h-11 text-left sm:min-h-0`}>compare what was said with what followed</button>.</p> : null}
      <FollowUps title={one ? 'Questions it can answer' : 'Questions for all of them'} headingLevel={2} items={one ? one.opening.questions : TOGETHER} onPick={onPick} />
    </div>
  );
}
