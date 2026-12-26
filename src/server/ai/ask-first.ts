import type { InstrumentRef } from '../../contracts/company.ts';
import { METRIC_BY_KEY } from '../../contracts/metrics.ts';
import { list } from '../../lib/board/rules.ts';
import { shortName } from '../../features/company/name.ts';
import { factsOnly, type CopilotOutcome } from './agents/copilot.ts';
import type { CopilotInput } from './agents/session.ts';
import { ABOUT_BOARD } from './board/when.ts';
import { companiesSharingAName, namesInQuestion } from './evidence/names.ts';
import { topicMetrics } from './evidence/topics.ts';
import { NO_ADVICE_NOTE } from './policy/notes.ts';
import type { AiDeps } from './types.ts';
import { normaliseText } from './validation/grounding.ts';

/** "Compare it with TCS", "uska ROCE TCS se zyada hai?": about more than the company that is named. */
const POINTS_BACK = /\b(?:it|its|they|them|their|both|(?:this|that)(?!\s+(?:year|quarter|month))|these|those|one|same|others?|compar\w*|versus|vs|against|than|differ\w*|too|also|instead|is[ks][aei]|us[ks][aei]|in[ks][aei]|un[ks][aei]|dono|usi|isi|wahi|bhi|mukabl[ae]|tulna)\b/i;

/** Our own words around what we have of a company, so that a suggestion is a real question about a real company. */
function suggestions(question: string, companies: readonly InstrumentRef[]): string[] {
  return companies.filter((c) => c.coverage).slice(0, 3).map((c) => { const [key] = topicMetrics(question, c.entityType).asked, label = key && METRIC_BY_KEY.get(key)?.label.replace(/ \([^)]*\)$/, ''); return label ? `What is the ${/^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1)} of ${shortName(c)}?` : `How is ${shortName(c)} doing?`; });
}
const COMPARES = /\b(?:compar\w*|versus|vs|against|than|differ\w*|both|dono|mukabl[ae]|tulna|se\s+(?:zyada|kam|behtar))\b/i, OF_MANY = /\b(?:which|companies|stocks|banks|list|screen|find|kaun\w*)\b/i;
/**
 * The names a question is about when none of them is in our list. Empty when it is also about a company we have. A follow-up
 * that names nobody goes on about the one asked for last: after "Tata Motors", "uska revenue?" is not about Tata Steel.
 */
export async function namesNobodyHas(input: Pick<CopilotInput, 'question' | 'history'>, asked: { unlisted: readonly string[]; /** The words name a company of ours. */ inWords: boolean; /** Something else to compare with: picked, on the board or spoken of. */ around: boolean }, market: AiDeps['market']): Promise<readonly string[]> {
  const { question } = input;
  if (asked.unlisted.length) return asked.inWords || (asked.around && COMPARES.test(question)) ? [] : asked.unlisted;
  if (asked.inWords || ABOUT_BOARD.test(question) || OF_MANY.test(question) || !(POINTS_BACK.test(question) || question.trim().split(/\s+/).length <= 5)) return [];
  for (const m of input.history.toReversed()) {
    if (m.role !== 'user') continue;
    const { companies, unlisted } = await namesInQuestion(m.content, market);
    if (companies.length || unlisted.length) return companies.length ? [] : unlisted;
  }
  return [];
}
/**
 * The question is about a company that is not in our list. Said at once and by name, whatever the conversation or the board
 * is about: a sister company with half of its name is another company. `titles`: documents of this person that carry the name.
 */
export async function notInOurList(input: CopilotInput, deps: AiDeps, names: readonly string[], titles: readonly string[]): Promise<CopilotOutcome> {
  const family = [...new Set(names.map((n) => n.split(' ')[0]))], hits = (await Promise.all(family.map((f) => deps.market.searchInstruments(f, { limit: 6 })))).flat();
  const sisters = [...new Map(hits.filter((h) => family.some((f) => shortName(h).toLowerCase().startsWith(f.toLowerCase()))).map((h) => [h.id, h])).values()];
  const nothing = await factsOnly({ ...input, question: '', instruments: [], board: undefined, recent: undefined, allowEmbedding: false, reframe: false }, deps, { code: 'not_listed', text: '' });
  return {
    ...nothing,
    answer: {
      headline: `We do not have ${list(names)} in our list of companies yet.${sisters.length ? ` ${list(sisters.map((s) => shortName(s)))} ${sisters.length === 1 ? 'is a different company' : 'are different companies'}.` : ''}`, headlineCitationIds: [], sections: [],
      gaps: [...(input.reframe ? [NO_ADVICE_NOTE] : []), 'No AI was asked, and this did not use your allowance.', ...(titles.length ? [`You added ${list(titles.map((t) => `“${t}”`))}. To ask about it, open it in My documents.`] : [])],
      followUps: input.reframe ? [] : suggestions(input.question, sisters),
    },
  };
}

/**
 * A plain reply when it is clear before any model is asked that there is nothing to answer from: we hold neither accounts
 * nor a report of the companies in question, or the name fits several. Null when a model may be able to help.
 */
export async function answerWithoutAsking(input: CopilotInput, deps: AiDeps, companies: readonly InstrumentRef[]): Promise<CopilotOutcome | null> {
  const question = normaliseText(input.question);
  const known = input.board?.onBoard.some((c) => c.coverage) ?? false;
  if (input.includePortfolio) return null;
  if (companies.length) {
    if (companies.some((c) => c.coverage)) return null;
    // After an earlier question, or with a board, the words may point back to a company we do know. A question that stands alone gets the plain reply.
    if ((input.history.length || known) && POINTS_BACK.test(question)) return null;
    // "TCS add karo" is an order about the board and not a question about figures.
    if (known && (ABOUT_BOARD.test(question) || !companies.some((c) => topicMetrics(question, c.entityType).asked.length))) return null;
    const read = await Promise.all(companies.map((c) => deps.filings.listFilings(c.id, input.userId)));
    if (read.flat().some((f) => f.status === 'INDEXED')) return null;
    const names = list(companies.map((c) => shortName(c)));
    return factsOnly({ ...input, instruments: [...companies], allowEmbedding: false }, deps, { code: 'no_accounts', text: `We hold no accounts or reports of ${names}, so we did not ask the AI. Add an annual report and we can answer from it. It did not use your allowance.` });
  }
  if (input.history.length || known) return null;
  const shared = await companiesSharingAName(question, deps.market);
  if (!shared) return null;
  const names = shared.companies.map((c) => shortName(c));
  const nothing = await factsOnly({ ...input, question: '', allowEmbedding: false, reframe: false }, deps, { code: 'which_company', text: '' });
  return {
    ...nothing, meant: shared.companies,
    answer: {
      // The first gap of such a reply stands above it on screen.
      headline: `Our list has ${list(names)}. Name one and ask again. Any other company with this name is not in our list yet, but you can add its report.`, headlineCitationIds: [], sections: [],
      gaps: [...(input.reframe ? [NO_ADVICE_NOTE] : []), `Which company do you mean by “${shared.word}”? This did not use your allowance.`],
      // A question for advice is not offered again with another name in it.
      followUps: input.reframe ? [] : suggestions(question, shared.companies),
    },
  };
}
