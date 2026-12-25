import { unstable_cache } from 'next/cache';
import Link from 'next/link';
import { externalUrl } from '@/components/data/safe-url';
import { buttonClasses } from '@/components/ui/button';
import type { CompanyView, FilingSummary } from '@/contracts';
import { readableQuote } from '@/lib/text';
import { diffFilings, type DiffSentence, type SectionDiff } from '@/server/ai/diff/filing-diff';
import { filingService } from '@/server/filings';
import { KEEP_SECONDS } from '@/server/market/kept';
import { AI_DISCLOSURE, visibleLicences } from '@/server/policy';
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
function Items({ title, items, count }: { title: string; items: DiffSentence[]; count: number }) {
  if (count === 0) return null;
  return (
    <div>
      <h5 className="font-sans text-sm font-semibold">{title} ({count})</h5>
      <ul className="mt-1 space-y-2 border-l-2 border-rule pl-3 text-sm">{items.map((s, i) => <li key={i} className="break-words"><Quote s={s} /></li>)}</ul>
      {count > items.length ? <p className="mt-1 pl-3 text-[13px] text-ink-faint">and {count - items.length} more in the report</p> : null}
    </div>
  );
}
function Section({ s }: { s: Shown }) {
  return (
    <details className="border-b border-rule">
      <summary className="min-h-11 cursor-pointer py-3">
        <h4 className="inline font-sans text-base font-semibold break-words">{s.section}</h4>
        <span className="block pl-4 text-[13px] text-ink-soft sm:inline sm:pl-2">{s.status === 'ADDED' ? 'New section' : s.status === 'REMOVED' ? 'Section removed' : `${s.counts.added} added, ${s.counts.removed} removed, ${s.counts.changed} reworded`}</span>
      </summary>
      <div className="space-y-4 pb-4">
        <Items title="Added" items={s.added} count={s.counts.added} />
        <Items title="Removed" items={s.removed} count={s.counts.removed} />
        {s.changed.length > 0 ? (
          <div>
            <h5 className="font-sans text-sm font-semibold">Reworded ({s.counts.changed})</h5>
            <ul className="mt-1 space-y-3 border-l-2 border-rule pl-3 text-sm">
              {s.changed.map((c, i) => <li key={i} className="space-y-1 break-words"><p className="text-ink-soft"><strong>Before:</strong> <Quote s={c.before} /></p><p><strong>Now:</strong> <Quote s={c.after} /></p></li>)}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  );
}
const Doc = ({ f }: { f: FilingSummary }) => { const url = externalUrl(f.sourceUrl); return url ? <a href={url} target="_blank" rel="noreferrer" className="text-pen underline underline-offset-4">{f.title}</a> : <>{f.title}</>; };

/** What is shown of a section: a few sentences of each kind, and how many there are. */
const shown = (s: SectionDiff) => ({ section: s.section, status: s.status, added: s.added.slice(0, PER_LIST), removed: s.removed.slice(0, PER_LIST), changed: s.changed.slice(0, PER_LIST), counts: { added: s.added.length, removed: s.removed.length, changed: s.changed.length } });
type Shown = ReturnType<typeof shown>;
/** Reads the whole text of two reports, megabytes for some, so the outcome is kept. No viewer: only shared filings are found. */
const changesBetween = (older: string, newer: string) => unstable_cache(async () => {
  const { totals, truncated, sections } = diffFilings(...(await Promise.all([filingService.getChunks(older, null), filingService.getChunks(newer, null)])));
  const size = (s: SectionDiff) => s.added.length + s.removed.length + s.changed.length;
  return { totals, truncated, sections: sections.filter((s) => size(s) > 0).sort((a, b) => size(b) - size(a)).slice(0, 12).map(shown) };
}, ['filing-changes-v1', older, newer, ...visibleLicences()], { revalidate: KEEP_SECONDS })();

/** The comparison is done by code on the shared filings only. No AI is involved. */
export async function TextChanges({ company, aiReady }: { company: CompanyView; /** Signed in, agreed to AI, and AI is set up. */ aiReady: boolean }) {
  const pair = comparableReports(company.filings);
  if (!pair) return null;
  const { totals, truncated, sections } = await changesBetween(pair.older.id, pair.newer.id);
  return (
    <div className="mt-6">
      <h3 className="text-lg">Wording</h3>
      <p className="mt-1 text-ink-soft">
        <Doc f={pair.newer} /> against <Doc f={pair.older} />. {totals.added} sentences were added, {totals.removed} removed and {totals.changed} reworded. Compared by code, sentence by sentence; the sections that changed most come first.
      </p>
      {truncated ? <p className="mt-1 text-sm text-ink-faint">Some sections are very long, so there we list added and removed sentences without matching reworded ones.</p> : null}
      {aiReady && sections.length > 0 ? <ExplainChanges olderFilingId={pair.older.id} newerFilingId={pair.newer.id} disclosure={AI_DISCLOSURE} /> : null}
      <div className="mt-3 border-t border-rule">{sections.map((s) => <Section key={s.section} s={s} />)}</div>
    </div>
  );
}
