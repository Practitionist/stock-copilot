import { BOTH_FIGURES, RESULT_LABELS, SAID_REASONS, type AskedDocument, type Citation, type SaidQuote, type SaidRow } from '@/contracts';
import { saidAndReported } from '@/server/filings';
import { subjects } from '@/server/filings/said/words';
import { longDate } from '../evidence/format';
import { GROUNDING_VALIDATOR_VERSION } from '../validation/grounding';
import type { CopilotOutcome } from './copilot';
import { asksWhatFollowed } from './said-question';

/** "Did they meet last year's growth guidance?" Answered from the comparison our code makes. No model takes part, so nothing can be argued into a result. */
export { asksWhatFollowed };
const MOST_ROWS = 8;
const FIRST = 'Compared by fixed rules, without AI. It did not use your allowance.';

function rowsFor(question: string, rows: readonly SaidRow[]): SaidRow[] {
  const asked = new Set(subjects(question).flatMap((s) => s.key || [])), growth = /\bgrowth\b|\bgrow\b/i.test(question);
  const about = rows.filter((r) => r.measure !== null && ((asked.has(r.measure) || (asked.has('margin') && /margin/.test(r.measure))) || (growth && r.measure === 'revenue' && / growth/.test(r.subject))));
  return (about.length ? about : [...rows]).slice(0, MOST_ROWS);
}
/** Null when there is nothing to set against each other. The question is then answered like any other. */
export async function whatFollowed(userId: string, question: string, documents: readonly AskedDocument[]): Promise<CopilotOutcome | null> {
  // With one document chosen, the person's others of that company are the other side.
  const view = await saidAndReported(userId, documents[0].id, documents.length > 1 ? documents.map((d) => d.id) : undefined);
  if (!view?.rows.length) return null;
  const citations: Citation[] = [];
  const cite = (q: SaidQuote, how: string): string => {
    const same = citations.find((c) => c.type === 'passage' && c.filingId === q.filingId && c.quote === q.quote);
    if (same) return same.id;
    const id = `p${citations.length + 1}`;
    citations.push({ type: 'passage', id, filingId: q.filingId, filingTitle: q.title, page: q.page, section: [how, q.who && `by ${q.who}`, q.date && `on ${longDate(q.date)}`].filter(Boolean).join(' '), quote: q.quote, provenance: { source: 'upload', sourceUrl: q.sourceUrl, asOf: q.date ?? 'unknown', licence: 'USER' } });
    return id;
  };
  const block = (q: SaidQuote, how: string) => { const id = cite(q, how); return { text: `${q.title}: "${q.quote}"`, citationIds: [id] }; };
  const sections = rowsFor(question, view.rows).map((r) => {
    const last = r.targets.at(-1)!, said = r.targets.map((t) => block(t, 'Said')), reported = r.reported ? [block(r.reported, 'Reported'), ...(r.reported.also ? [block(r.reported.also, 'Reported')] : [])] : [], later = r.later.map((q) => block(q, q.date && last.date && q.date <= last.date ? 'Said' : 'Said later'));
    const ids = [...said, ...reported].flatMap((b) => b.citationIds);
    const figures = last.range ? [{ text: `${BOTH_FIGURES}${r.targets.map((t) => t.range).join(', then ')}${r.reported ? `. Reported: ${r.reported.figure}` : ''}.${r.targets.length > 1 && r.reported && !r.reason ? ` ${r.targets.map((t) => `${t.range}: ${t.result ? RESULT_LABELS[t.result].toLowerCase() : 'no result'}`).join('. ')}.` : ''}`, citationIds: ids }] : [];
    return { title: `${r.subject}${r.due ? `, period to ${longDate(r.due)}` : ''}: ${last.result && !r.reason ? RESULT_LABELS[last.result].toLowerCase() : 'no result'}`, blocks: [...said, ...reported, ...later, ...figures, ...(r.reason ? [{ text: SAID_REASONS[r.reason], citationIds: [] }] : [])] };
  });
  return {
    answer: { headline: `What ${view.company} said would come, and what it reported later, from ${view.documents.length} of your documents.`, headlineCitationIds: [], sections, gaps: [FIRST], followUps: [] },
    citations, outcome: 'FACTS_ONLY', chargeable: false, cancelled: false, modelId: null, prompts: [], usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 },
    validation: { outcome: 'FACTS_ONLY', validatorVersion: GROUNDING_VALIDATOR_VERSION, firstPass: true, repaired: false, removedBlocks: 0, issues: [], reason: 'said_and_reported' },
    evidence: { facts: [], passages: citations.flatMap((c) => (c.type === 'passage' ? [{ id: c.id, chunkId: '', filingId: c.filingId, instrumentId: null }] : [])), injectionsRemoved: 0 }, thesisDraft: null,
  };
}
