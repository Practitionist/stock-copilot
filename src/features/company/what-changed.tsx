import Link from 'next/link';
import { externalUrl } from '@/components/data/safe-url';
import { buttonClasses } from '@/components/ui/button';
import type { CompanyView, FilingSummary } from '@/contracts';
import { readableQuote } from '@/lib/text';
import { diffFilings, type DiffSentence, type SectionDiff } from '@/server/ai/diff/filing-diff';
import { filingService } from '@/server/filings';
import { AI_DISCLOSURE } from '@/server/policy';
import { ExplainChanges } from './explain-changes';
import { comparableReports } from './sections';

/** Shown as a link first: comparing two long reports takes a moment and most readers only want the figures. */
export function TextChangesPrompt({ company, href }: { company: CompanyView; href: string }) {
  const pair = comparableReports(company.filings);
  if (!pair) return <p className="mt-4 text-sm text-ink-soft">The wording cannot be compared yet: we need the text of two yearly reports.</p>;
  return <Link href={href} rel="nofollow" scroll={false} className={buttonClasses('secondary', 'md', 'mt-4')}>Compare the wording of the two reports</Link>;
}

const PER_LIST = 4;
const Quote = ({ s }: { s: DiffSentence }) => <>{readableQuote(s.text)}{s.page === null ? null : <span className="text-[13px] text-ink-faint"> (page {s.page})</span>}</>;
function Items({ title, items }: { title: string; items: DiffSentence[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h5 className="font-sans text-sm font-semibold">{title} ({items.length})</h5>
      <ul className="mt-1 space-y-2 border-l-2 border-rule pl-3 text-sm">{items.slice(0, PER_LIST).map((s, i) => <li key={i} className="break-words"><Quote s={s} /></li>)}</ul>
      {items.length > PER_LIST ? <p className="mt-1 pl-3 text-[13px] text-ink-faint">and {items.length - PER_LIST} more in the report</p> : null}
    </div>
  );
}
function Section({ s }: { s: SectionDiff }) {
  return (
    <details className="border-b border-rule">
      <summary className="min-h-11 cursor-pointer py-3">
        <h4 className="inline font-sans text-base font-semibold break-words">{s.section}</h4>
        <span className="block pl-4 text-[13px] text-ink-soft sm:inline sm:pl-2">{s.status === 'ADDED' ? 'New section' : s.status === 'REMOVED' ? 'Section removed' : `${s.added.length} added, ${s.removed.length} removed, ${s.changed.length} reworded`}</span>
      </summary>
      <div className="space-y-4 pb-4">
        <Items title="Added" items={s.added} />
        <Items title="Removed" items={s.removed} />
        {s.changed.length > 0 ? (
          <div>
            <h5 className="font-sans text-sm font-semibold">Reworded ({s.changed.length})</h5>
            <ul className="mt-1 space-y-3 border-l-2 border-rule pl-3 text-sm">
              {s.changed.slice(0, PER_LIST).map((c, i) => <li key={i} className="space-y-1 break-words"><p className="text-ink-soft"><strong>Before:</strong> <Quote s={c.before} /></p><p><strong>Now:</strong> <Quote s={c.after} /></p></li>)}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  );
}
const Doc = ({ f }: { f: FilingSummary }) => { const url = externalUrl(f.sourceUrl); return url ? <a href={url} target="_blank" rel="noreferrer" className="text-pen underline underline-offset-4">{f.title}</a> : <>{f.title}</>; };

/** The comparison is done by code on the shared filings only. No AI is involved. */
export async function TextChanges({ company, aiReady }: { company: CompanyView; /** Signed in, agreed to AI, and AI is set up. */ aiReady: boolean }) {
  const pair = comparableReports(company.filings);
  if (!pair) return null;
  const [older, newer] = await Promise.all([filingService.getChunks(pair.older.id, null), filingService.getChunks(pair.newer.id, null)]);
  const diff = diffFilings(older, newer);
  const size = (s: SectionDiff) => s.added.length + s.removed.length + s.changed.length;
  const sections = diff.sections.filter((s) => size(s) > 0).sort((a, b) => size(b) - size(a)).slice(0, 12);
  return (
    <div className="mt-6">
      <h3 className="text-lg">Wording</h3>
      <p className="mt-1 text-ink-soft">
        <Doc f={pair.newer} /> against <Doc f={pair.older} />. {diff.totals.added} sentences were added, {diff.totals.removed} removed and {diff.totals.changed} reworded. Compared by code, sentence by sentence; the sections that changed most come first.
      </p>
      {diff.truncated ? <p className="mt-1 text-sm text-ink-faint">Some sections are very long, so there we list added and removed sentences without matching reworded ones.</p> : null}
      {aiReady && sections.length > 0 ? <ExplainChanges olderFilingId={pair.older.id} newerFilingId={pair.newer.id} disclosure={AI_DISCLOSURE} /> : null}
      <div className="mt-3 border-t border-rule">{sections.map((s) => <Section key={s.section} s={s} />)}</div>
    </div>
  );
}
