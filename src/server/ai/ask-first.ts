import type { InstrumentRef } from '../../contracts/company.ts';
import { list } from '../../lib/board/rules.ts';
import { shortName } from '../../features/company/name.ts';
import { factsOnly, type CopilotOutcome } from './agents/copilot.ts';
import type { CopilotInput } from './agents/session.ts';
import { companiesSharingAName } from './evidence/facts-only.ts';
import { NO_ADVICE_NOTE } from './policy/notes.ts';
import type { AiDeps } from './types.ts';

/**
 * A plain reply when it is clear before any model is asked that there is nothing to answer from: we hold neither accounts
 * nor a report of the companies in question, or the name fits several. Null when a model may be able to help.
 */
export async function answerWithoutAsking(input: CopilotInput, deps: AiDeps, companies: readonly InstrumentRef[]): Promise<CopilotOutcome | null> {
  // With companies we do know on the board, or a question before this one, there may be more to it.
  if (input.board?.onBoard.some((c) => c.coverage) || input.includePortfolio) return null;
  if (companies.length) {
    if (companies.some((c) => c.coverage)) return null;
    const read = await Promise.all(companies.map((c) => deps.filings.listFilings(c.id, input.userId)));
    if (read.flat().some((f) => f.status === 'INDEXED')) return null;
    const names = list(companies.map((c) => shortName(c)));
    return factsOnly({ ...input, instruments: [...companies], allowEmbedding: false }, deps, { code: 'no_accounts', text: `We hold no accounts or reports of ${names}, so we did not ask the AI. Add an annual report and we can answer from it. It did not use your allowance.` });
  }
  if (input.history.length) return null;
  const shared = await companiesSharingAName(input.question, deps.market);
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
      followUps: input.reframe ? [] : names.slice(0, 4).map((n) => input.question.replace(shared.word, n)).filter((q) => q.length <= 300),
    },
  };
}
