import { Fragment } from 'react';
import { CitationMark } from '@/components/data/citation-mark';
import { QuoteText } from '@/components/data/quote-text';
import { speakerOf } from '@/server/filings/read/speakers';
import { DataGapNote } from '@/components/data/notes';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import type { Answer, Citation } from '@/contracts';
import { Explained } from '@/components/data/explained';
import { METRICS, WARNING_PLACES } from '@/contracts';
import { explainFirst } from '@/lib/glossary';
import { arrangeFacts } from './facts-table';

const PLACES: ReadonlySet<string> = new Set(Object.values(WARNING_PLACES));
const PLAIN: ReadonlyMap<string, string> = new Map(METRICS.map((m) => [m.label, m.key === 'operating_margin' ? 'What is left from each sale after running costs. EBIT is profit before interest and tax' : m.plain]));

/** Figures and passages found by rules. Laid out as data, because no one wrote it as prose. */
export function FactsView({ answer, citations, numbers, plainWords }: { answer: Answer; citations: readonly Citation[]; numbers: ReadonlyMap<string, number>; plainWords: boolean }) {
  const mark = (c: Citation) => { const n = numbers.get(c.id); return n ? <CitationMark citation={c} n={n} /> : null; };
  const byId = new Map(citations.map((c) => [c.id, c]));
  const sections = arrangeFacts(answer, citations);
  const titles = sections.flatMap((s) => s.passages.map((p) => p.citation.filingTitle));
  const explained = plainWords ? explainFirst(titles) : titles.map((text) => [{ text }]);
  const before = (si: number) => sections.slice(0, si).reduce((n, s) => n + s.passages.length, 0);
  return (
    <div className="space-y-6">
      {answer.sections.length === 0 ? <p className="text-lg">{answer.headline}</p> : null}
      {sections.map((s, si) => (
        <section key={s.title} className="space-y-3">
          <h3 className="text-lg">{s.title}</h3>
          {s.rows.length > 0 ? (
            <Table caption={s.title} hideCaption stack={s.periods.length > 1}>
              <THead><Tr><Th>Measure</Th>{s.periods.map((p) => <Th key={p} numeric>{p}</Th>)}</Tr></THead>
              <TBody>
                {s.rows.map((r) => (
                  <Tr key={r.measure}>
                    <Th scope="row">{r.measure}{plainWords && PLAIN.has(r.measure) ? <span className="block text-[13px] font-normal text-ink-soft">{PLAIN.get(r.measure)}</span> : null}</Th>
                    {s.periods.map((p) => <Td key={p} numeric label={p}>{r.cells[p] ? <span className="whitespace-nowrap">{r.cells[p].display} {mark(r.cells[p])}</span> : <span className="text-ink-faint">Not available</span>}</Td>)}
                  </Tr>
                ))}
              </TBody>
            </Table>
          ) : null}
          {s.passages.map(({ citation, quote }, i) => (
            <figure key={citation.id}>
              <figcaption className="text-sm font-semibold">{/* In a call and in an auditor's report it matters most whose words these are. */}{speakerOf(citation.section) || PLACES.has((citation.section ?? '').replace(/ \([^)]*\)$/, '')) ? citation.section : <Explained parts={explained[before(si) + i]} />}{citation.page === null ? '' : `, page ${citation.page}`} {mark(citation)}</figcaption>
              <blockquote className="mt-1 border-l-2 border-rule-strong pl-3 break-words text-ink-soft"><QuoteText quote={quote} /></blockquote>
            </figure>
          ))}
          {s.other.map((b, i) => <p key={i}>{b.text}{b.citationIds.map((id) => { const c = byId.get(id); return c ? <Fragment key={id}> {mark(c)}</Fragment> : null; })}</p>)}
        </section>
      ))}
      {answer.gaps.length > 0 ? <DataGapNote gaps={answer.gaps} /> : null}
    </div>
  );
}
