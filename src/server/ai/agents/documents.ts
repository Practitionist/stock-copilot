import type { Answer, Passage } from '../../../contracts/index.ts';
import { DOCUMENT_TYPE_NAMES, type AskedDocument } from '../../../contracts/document.ts';
import { longDate } from '../evidence/format.ts';
import { groupIn } from '../evidence/groups.ts';
import { EvidenceLedger } from '../evidence/ledger.ts';
import { choosePassages } from '../evidence/passages.ts';
import { pieces } from '../evidence/sentences.ts';
import { searchTerms, type Term } from '../evidence/topics.ts';
import { REMOVED_MARK, safeLabel } from '../evidence/untrusted.ts';
import type { AiDeps } from '../types.ts';
import { extractNumbers, findAdvisoryLanguage, normaliseText } from '../validation/grounding.ts';
import { findTerms } from '../validation/terms.ts';
import { isSlideLine } from '../../filings/read/opening.ts';
import { speakerOf } from '../../filings/read/speakers.ts';
import type { CopilotSession } from './session.ts';

/** A question about the person's own documents. They are read first, and the answer comes from them. */
/** A call or a results release fits whole, three calls too. So "it does not say" is said after reading all of it. */
const WHOLE_TOKENS = 45_000;
const PASSAGES = 24;

export const describeDocuments = (documents: readonly AskedDocument[]): string => `The reader's documents, oldest first:\n${documents.map((d) => `- "${safeLabel(d.title)}" | ${DOCUMENT_TYPE_NAMES[d.type]}${d.companyName ? ` | ${safeLabel(d.companyName, 60)}` : ''}${d.instrumentId ? ` | ${d.instrumentId}` : ''}${d.periodEnd ? ` | about the period to ${longDate(d.periodEnd)}` : ''}${d.date ? ` | said or published on ${longDate(d.date)}` : ''}`).join('\n')}`;

/** Words for the document itself and the people in it. Every page has them, so they find nothing. */
const OF_DOCUMENTS = /^(?:call|document|transcript|presentation|slide|release|report|page|management|analyst|mention|tone|buy|sell|hold|after|baare|bola|bole|kaha)/;
/** "Margins, against all private sector banks" looks for margins. */
const OF_GROUP = /^(?:private|pvt|sector|bank|lender|indian)/;
const termsOf = (question: string, documents: readonly AskedDocument[]) => searchTerms(question, documents.flatMap((d) => d.companyName ?? [])).filter((t) => !OF_DOCUMENTS.test(t.word) && !(groupIn(question, []) && OF_GROUP.test(t.word)));
/** "Thank you. Please go ahead." carries nothing. A short question does. */
const isTalk = (p: Passage) => p.text.length < 60 && !/[\d?]/.test(p.text);
const useful = (p: Passage) => !isTalk(p) && speakerOf(p.section)?.role !== 'moderator';

/** Puts the documents in the evidence: whole when they are short, else the passages that fit the question. */
export async function readFirst(session: CopilotSession): Promise<void> {
  const { input, deps, ledger } = session;
  const documents = input.documents ?? [];
  input.onProgress('reading', documents.length === 1 ? `Reading ${safeLabel(documents[0].title, 80)}` : `Reading ${documents.length} documents`);
  if (documents.reduce((n, d) => n + d.tokens, 0) <= WHOLE_TOKENS) {
    const all = await Promise.all(documents.map((d) => deps.filings.getChunks(d.id, input.userId)));
    for (const p of all.flat().filter(useful)) ledger.addPassage(p);
    session.readWhole = true;
    return;
  }
  for (const p of await searchEach(documents, input, deps)) ledger.addPassage(p);
}

async function searchEach(documents: readonly AskedDocument[], input: Pick<CopilotSession['input'], 'question' | 'userId' | 'allowEmbedding'>, deps: AiDeps): Promise<Passage[]> {
  const limit = Math.max(5, Math.floor(PASSAGES / documents.length));
  const terms = termsOf(normaliseText(input.question), documents), query = terms.map((t) => t.word.replaceAll('|', ' ')).join(' ') || input.question;
  const found = await Promise.all(documents.map((d) => deps.filings.search({ query, filingIds: [d.id], viewerId: input.userId, limit, allowEmbedding: input.allowEmbedding })));
  return found.flat().filter(useful);
}

/** Slides speak in lines, not in sentences. One line of each slide, where it names the subject and has a figure. */
function slideLines(found: readonly Passage[], ledger: EvidenceLedger, terms: readonly Term[]): ReturnType<typeof choosePassages> {
  const subjects = terms.filter((t) => !t.movement);
  return found.flatMap((passage) => {
    const stored = ledger.addPassage(passage), line = stored && pieces(stored.text).find((p) => /\d/.test(p.text) && isSlideLine(p.text) && subjects.some((t) => t.find.test(p.text)) && !findAdvisoryLanguage(p.text).length && !p.text.includes(REMOVED_MARK));
    return line ? [{ passage, id: stored.id, quote: line.text }] : [];
  }).slice(0, 3);
}

/** Written by code when no AI may write, or when what it wrote could not be supported: the sentences that speak about the subject, and nothing from anywhere else. */
export async function documentsOnly(input: Pick<CopilotSession['input'], 'question' | 'userId' | 'allowEmbedding' | 'instruments'> & { documents: readonly AskedDocument[] }, deps: AiDeps, reason: string): Promise<{ answer: Answer; ledger: EvidenceLedger }> {
  const { documents } = input, ledger = new EvidenceLedger(), question = normaliseText(input.question);
  ledger.setUserCompanies(input.instruments);
  const terms = termsOf(question, documents);
  const chosen = !terms.length ? [] : await Promise.all(documents.map(async (d) => {
    const found = await searchEach([d], input, deps), full = choosePassages(found, ledger, terms, question), lines = full.length || !['PRESENTATION', 'OTHER'].includes(d.type) ? full : slideLines(found, ledger, terms);
    // A note says it in few words. On a call a short sentence is mostly talk, unless it has a figure.
    const short = lines.length || d.type === 'ANNUAL_REPORT' ? [] : choosePassages(found, ledger, terms, question, true).filter((q) => d.type !== 'TRANSCRIPT' || /\d/.test(q.quote));
    return { d, quotes: lines.length ? lines : short };
  }));
  const sections = chosen.filter((c) => c.quotes.length).map(({ d, quotes }) => ({
    title: `From ${safeLabel(d.title, 100)}`,
    blocks: quotes.map(({ passage, id, quote }) => { ledger.showQuote(id, quote); const who = d.type === 'TRANSCRIPT' ? speakerOf(passage.section) : null; return { text: `${who ? `${who.name}${who.role ? `, ${who.role}` : ''}: ` : ''}"${quote}"`, citationIds: [id] }; }),
  }));
  const titles = documents.length === 1 ? `“${safeLabel(documents[0].title, 80)}”` : 'these documents', first = sections[0]?.blocks[0];
  return { ledger, answer: { headline: first ? `Here is what comes closest in ${titles}.` : `We found nothing about this in ${documents.length === 1 ? 'the document' : 'these documents'}.`, headlineCitationIds: first?.citationIds ?? [], sections, gaps: [reason], followUps: [] } };
}

/** "The transcript does not mention a dividend": nothing was found, said as if it were a finding. A question with a wrong claim in it is another matter: "it does not say that margins will fall". */
export const saysNothing = (headline: string): boolean => /\b(?:documents?|transcripts?|calls?|releases?|presentations?|reports?|passages?)\b[^.]*\b(?:do|does|did)\s*(?:not|n['’]t)\s+(?:say|mention|give|state|contain|include|report|discuss|cover|provide|disclose|specify)\b(?!\s+that\b)|\b(?:is|are|was|were)\s*(?:not|n['’]t)\s+(?:mentioned|given|stated|discussed|disclosed|included|covered|provided)\b/i.test(headline);
export const notFound = (session: CopilotSession): string => `The AI ${session.readWhole ? 'read all of it' : 'searched it'} and found no answer to this. It did not use your allowance.`;
/** A figure of the question that the document never prints: "Why will margins fall to 12%?" Said only after all of it was read. */
export function figuresNotThere(session: CopilotSession): string[] {
  if (!session.readWhole) return [];
  const key = (n: { digits: string; isPercent: boolean }) => `${n.digits}${n.isPercent ? '%' : ''}`;
  const printed = new Set([...session.ledger.passages.values()].flatMap((p) => extractNumbers(normaliseText(p.text)).map(key)));
  return extractNumbers(normaliseText(session.input.question)).filter((n) => n.context === 'value' && !printed.has(key(n))).map((n) => `“${n.raw.trim()}” does not appear in ${session.input.documents!.length === 1 ? 'the document' : 'the documents'}.`);
}
/** They ask what somebody said about the future, which is a question about the past. */
export const asksWhatWasSaid = (question: string): boolean => /\b(?:did|do|does|has|have)\b[^?]*\b(?:management|they|the\s+(?:company|bank|document|call|report|release)|analysts?|it|\p{Lu}\p{Ll}+)\b[^?]*\b(?:say|said|expect|guide|guided|mention|answer|think|explain|give|given)\b/iu.test(question) && !/\b(?:should|shall|can|must)\s+(?:i|we)\b|\b(?:buy|sell|hold|invest|target\s+price|share\s+price|stock\s+price)\b/i.test(question);

/** The gap of an answer about a document is about that document, not about everything we hold. */
/** What a company says in its own document is not good or bad news because somebody asked whether to buy. All of it goes under one plain title. */
export function unsorted(answer: Answer): Answer {
  const sided = (title: string) => /^Evidence (?:that supports|to worry)/i.test(title), title = 'What the filings say';
  if (!answer.sections.some((s) => sided(s.title))) return answer;
  const [first, ...more] = answer.sections.filter((s) => sided(s.title) || s.title === title);
  return { ...answer, sections: answer.sections.flatMap((s) => (s === first ? [{ title, blocks: [s, ...more].flatMap((x) => x.blocks) }] : more.includes(s) ? [] : [s])) };
}
const QUALIFIER = /\b(?:guidance|guided|outlook|forecasts?|targets?|expect(?:s|ed|ations?)?|break-?down|split|reasons?)\b/i;
/** "Revenue growth is not in the document", when only guidance on it is missing: the note says what exactly is missing, or it goes when the document does speak of that. */
export function preciseGaps(gaps: readonly string[], session: Pick<CopilotSession, 'input' | 'ledger'>): string[] {
  const asked = QUALIFIER.exec(session.input.question)?.[0].toLowerCase(), read = [...session.ledger.passages.values()].map((p) => p.text);
  const what = asked === undefined ? null : /^(?:expect|guid|outlook|forecast)/.test(asked) ? 'guidance on' : /^target/.test(asked) ? 'a target for' : /^reason/.test(asked) ? 'the reason for' : 'the split of';
  return [...new Set(gaps.flatMap((g) => {
    const m = /^(Not in the sources we have: |We did not find this in the document: )(.+)\.$/.exec(g), subject = m?.[2] ?? '', terms = findTerms(subject);
    if (!m || !terms.length || QUALIFIER.test(subject)) return [g];
    const there = terms.every((t) => read.some((p) => findTerms(p).some((x) => [...t.keys].some((k) => x.keys.has(k)))));
    if (!there) return [g];
    // Named with more than the measure, such as "by region": that is what is missing.
    const rest = terms.reduce((s, t) => s.replace(t.text, ' '), subject).replace(/\b(?:for|of|the|its|in|and|or)\b/gi, ' ').trim(), named = [...session.ledger.companies.values()].some((c) => rest && c.name.toLowerCase().startsWith(rest.toLowerCase().split(' ')[0]));
    return rest && !named ? [g] : what ? [`${m[1]}${what} ${subject}.`] : [];
  }))];
}

export const inDocument = (gap: string): string => gap.replace(/^Not in the sources we have: /, 'We did not find this in the document: ');
