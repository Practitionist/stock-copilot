import { unitNote, WARNING_PLACES, WARNING_TEXT, type AskedDocument, type Citation, type WarningQuote, type WarningsView } from '@/contracts';
import { getWarnings } from '@/server/filings';
import { list } from '@/lib/board/rules';
import { GROUNDING_VALIDATOR_VERSION } from '../validation/grounding';
import type { CopilotOutcome } from './copilot';
import { asksForWarnings } from './warnings-question';

/** "Any warnings in this report?" Answered from what our rules find in it. No model takes part. */
export { asksForWarnings };
const NOTE = 'Found by fixed rules, without AI. It did not use your allowance. These are things people look at twice, not a verdict on the company.';

/** Null when no annual report is chosen. The question is then answered like any other. With several, each gets its own part. */
export async function warningsOf(userId: string, documents: readonly AskedDocument[]): Promise<CopilotOutcome | null> {
  const reports = documents.filter((d) => d.type === 'ANNUAL_REPORT').toReversed(), others = documents.filter((d) => d.type !== 'ANNUAL_REPORT');
  if (!reports.length) return null;
  const views = await Promise.all(reports.map((r) => getWarnings(userId, r.id))), citations: Citation[] = [], several = views.length > 1;
  const parts = views.map((view) => {
    const { document: d } = view, titled = (title: string) => (several ? `${d.title}: ${title.replace(/^./, (c) => c.toLowerCase())}` : title);
    const block = (q: WarningQuote) => {
      const id = `p${citations.length + 1}`, unit = unitNote(q), said = `${WARNING_PLACES[q.place]}${unit ? ` (${unit})` : ''}`;
      citations.push({ type: 'passage', id, filingId: d.id, filingTitle: d.title, page: q.page, section: said, quote: q.quote, provenance: { source: 'upload', sourceUrl: d.sourceUrl, asOf: d.periodEnd ?? 'unknown', licence: 'USER' } });
      return { text: `${said}: "${q.quote}"`, citationIds: [id] };
    };
    const of = (state: WarningsView['items'][number]['state']) => view.items.filter((i) => i.state === state), unsure = of('NOT_FOUND').map((i) => WARNING_TEXT[i.id].title.replace(/^./, (c) => c.toLowerCase()));
    const found = of('FOUND'), look = of('LOOK'), none = of('NONE'), about = several ? `In ${d.title}: w` : 'W';
    return {
      count: found.length, title: d.title,
      sections: [
        // All of its words: another subject may point to any of them.
        ...found.map((i) => ({ title: titled(WARNING_TEXT[i.id].title), blocks: [...i.quotes.map(block), ...i.quotes.flatMap((q) => (q.table ? [{ text: `The table is on page ${q.table}.`, citationIds: [] }] : [])), ...(i.see.length ? [{ text: `See ${i.quotes.length ? 'also ' : ''}“${list(i.see.map((s) => WARNING_TEXT[s].title))}” above.`, citationIds: [] }] : []), { text: WARNING_TEXT[i.id].why, citationIds: [] }] })),
        ...(look.length ? [{ title: titled('Look here: words near a subject, or a no for part of it'), blocks: look.flatMap((i) => i.quotes.slice(0, 1).map(block)) }] : []),
        ...(none.length ? [{ title: titled('The report denies it, in these words'), blocks: none.flatMap((i) => i.quotes.slice(0, 1).map(block)) }] : []),
      ],
      gaps: [...(unsure.length ? [`${about}e are not sure of anything about these: ${list(unsure)}. They may still be in the report.`] : []), ...(view.audited ? [] : [`${about}e could not find an auditor’s report in this document.`])],
    };
  });
  const says = ({ count, title }: { count: number; title: string }) => (count ? `${count} ${count === 1 ? 'thing' : 'things'} to look at twice in ${title}.` : `We found nothing of what we look for in ${title}.`);
  return {
    answer: {
      headline: parts.map(says).join(' '), headlineCitationIds: [], sections: parts.flatMap((p) => p.sections),
      gaps: [`From ${list(parts.map((p) => p.title))}. ${NOTE}`, ...parts.flatMap((p) => p.gaps), ...(others.length ? [`This check reads annual reports only, so it left out ${list(others.map((d) => d.title))}.`] : [])], followUps: [],
    },
    citations, outcome: 'FACTS_ONLY', chargeable: false, cancelled: false, modelId: null, prompts: [], usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
    validation: { outcome: 'FACTS_ONLY', validatorVersion: GROUNDING_VALIDATOR_VERSION, firstPass: true, repaired: false, removedBlocks: 0, issues: [], reason: 'report_warnings' },
    evidence: { facts: [], passages: citations.flatMap((c) => (c.type === 'passage' ? [{ id: c.id, chunkId: '', filingId: c.filingId, instrumentId: null }] : [])), injectionsRemoved: 0 }, thesisDraft: null,
  };
}
