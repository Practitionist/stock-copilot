import { unitNote, WARNING_PLACES, WARNING_TEXT, type AskedDocument, type Citation, type WarningQuote, type WarningsView } from '@/contracts';
import { getWarnings } from '@/server/filings';
import { list } from '@/lib/board/rules';
import { GROUNDING_VALIDATOR_VERSION } from '../validation/grounding';
import type { CopilotOutcome } from './copilot';
import { asksForWarnings } from './warnings-question';

/** "Any warnings in this report?" Answered from what our rules find in it. No model takes part. */
export { asksForWarnings };
const first = (title: string) => `From ${title}. Found by fixed rules, without AI. It did not use your allowance. These are things people look at twice, not a verdict on the company.`;

/** Null when no annual report is chosen. The question is then answered like any other. */
export async function warningsOf(userId: string, documents: readonly AskedDocument[]): Promise<CopilotOutcome | null> {
  const report = documents.findLast((d) => d.type === 'ANNUAL_REPORT');
  if (!report) return null;
  const view = await getWarnings(userId, report.id), citations: Citation[] = [];
  const block = (q: WarningQuote) => {
    const id = `p${citations.length + 1}`, unit = unitNote(q), said = `${WARNING_PLACES[q.place]}${unit ? ` (${unit})` : ''}`;
    citations.push({ type: 'passage', id, filingId: view.document.id, filingTitle: view.document.title, page: q.page, section: said, quote: q.quote, provenance: { source: 'upload', sourceUrl: view.document.sourceUrl, asOf: view.document.periodEnd ?? 'unknown', licence: 'USER' } });
    return { text: `${said}: "${q.quote}"`, citationIds: [id] };
  };
  const of = (state: WarningsView['items'][number]['state']) => view.items.filter((i) => i.state === state), names = (state: Parameters<typeof of>[0]) => list(of(state).map((i) => WARNING_TEXT[i.id].title.replace(/^./, (c) => c.toLowerCase())));
  const found = of('FOUND'), look = of('LOOK'), none = of('NONE');
  const sections = [
    ...found.map((i) => ({ title: WARNING_TEXT[i.id].title, blocks: [...i.quotes.slice(0, 2).map(block), ...i.quotes.slice(0, 2).flatMap((q) => (q.table ? [{ text: `The table is on page ${q.table}.`, citationIds: [] }] : [])), ...(i.see.length ? [{ text: `See ${i.quotes.length ? 'also ' : ''}“${list(i.see.map((s) => WARNING_TEXT[s].title))}” above.`, citationIds: [] }] : []), { text: WARNING_TEXT[i.id].why, citationIds: [] }] })),
    ...(look.length ? [{ title: 'Look here: words near a subject, or a no for part of it', blocks: look.flatMap((i) => i.quotes.slice(0, 1).map(block)) }] : []),
    ...(none.length ? [{ title: 'The report denies it, in these words', blocks: none.flatMap((i) => i.quotes.slice(0, 1).map(block)) }] : []),
  ];
  return {
    answer: {
      headline: found.length ? `${found.length} ${found.length === 1 ? 'thing' : 'things'} to look at twice in ${view.document.title}.` : `We found nothing of what we look for in ${view.document.title}.`, headlineCitationIds: [], sections,
      gaps: [first(view.document.title), ...(of('NOT_FOUND').length ? [`We are not sure of anything about these: ${names('NOT_FOUND')}. They may still be in the report.`] : []), ...(view.audited ? [] : ['We could not find an auditor’s report in this document.'])], followUps: [],
    },
    citations, outcome: 'FACTS_ONLY', chargeable: false, cancelled: false, modelId: null, prompts: [], usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
    validation: { outcome: 'FACTS_ONLY', validatorVersion: GROUNDING_VALIDATOR_VERSION, firstPass: true, repaired: false, removedBlocks: 0, issues: [], reason: 'report_warnings' },
    evidence: { facts: [], passages: citations.flatMap((c) => (c.type === 'passage' ? [{ id: c.id, chunkId: '', filingId: c.filingId, instrumentId: null }] : [])), injectionsRemoved: 0 }, thesisDraft: null,
  };
}
