import type { InstrumentRef } from '../../contracts/company.ts';
import { list } from '../../lib/board/rules.ts';
import { shortName } from '../../features/company/name.ts';
import { factsOnly, type CopilotOutcome } from './agents/copilot.ts';
import type { CopilotInput } from './agents/session.ts';
import { ABOUT_BOARD } from './board/when.ts';
import { companiesSharingAName } from './evidence/facts-only.ts';
import { topicMetrics } from './evidence/topics.ts';
import { NO_ADVICE_NOTE } from './policy/notes.ts';
import type { AiDeps } from './types.ts';
import { normaliseText } from './validation/grounding.ts';

/** "Compare it with TCS", "uska ROCE TCS se zyada hai?": about more than the company that is named. */
const POINTS_BACK = /\b(?:it|its|they|them|their|both|(?:this|that)(?!\s+(?:year|quarter|month))|these|those|one|same|others?|compar\w*|versus|vs|against|than|differ\w*|too|also|instead|is[ks][aei]|us[ks][aei]|in[ks][aei]|un[ks][aei]|dono|usi|isi|wahi|bhi|mukabl[ae]|tulna)\b/i;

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
    ...nothing,
    answer: {
      // The first gap of such a reply stands above it on screen.
      headline: `Our list has ${list(names)}. Name one and ask again. Any other company with this name is not in our list yet.`, headlineCitationIds: [], sections: [],
      gaps: [...(input.reframe ? [NO_ADVICE_NOTE] : []), `Which company do you mean by “${shared.word}”? This did not use your allowance.`],
      // A question for advice is not offered again with another name in it.
      followUps: input.reframe ? [] : names.slice(0, 4).map((n) => question.replace(shared.word, n)).filter((q) => q.length <= 300),
    },
  };
}
