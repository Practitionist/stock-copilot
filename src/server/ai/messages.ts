import { answerSchema, type BoardChange, type MessageContent } from '@/contracts';
import type { Prisma } from '@/generated/prisma/client';
import type { CopilotOutcome } from './agents/copilot';
import type { GateDecision } from './policy/gate';

const FACTS_DISCLOSURE = 'Figures and passages selected by rules, not written by AI. For research and education only; not investment advice or a recommendation to buy, sell or hold.';
/** Says what was checked and what was not. "Verified" on its own would promise too much. */
const AI_ANSWER_DISCLOSURE = 'Written by AI from the sources shown. We checked its numbers, quotes and sources with code. We cannot check that every conclusion is right, so open the sources before you rely on it. For research and education only; not investment advice or a recommendation to buy, sell or hold.';

export const declineMessage = (g: Extract<GateDecision, { action: 'DECLINE' }>): Extract<MessageContent, { type: 'answer' }> => ({
  type: 'answer', outcome: 'DECLINED', charged: false, modelLabel: null, disclosure: FACTS_DISCLOSURE, citations: [],
  answer: answerSchema.parse({ headline: g.headline, headlineCitationIds: [], sections: [], gaps: g.help, followUps: g.followUps }),
});
/** `change` is what the answer did to the board. */
export const toMessage = (o: CopilotOutcome, charged: boolean, change: BoardChange | null): Extract<MessageContent, { type: 'answer' }> => ({
  ...(change ? { board: change } : {}),
  type: 'answer', answer: o.answer, citations: o.citations, outcome: o.outcome, charged,
  modelLabel: o.outcome === 'FACTS_ONLY' || o.outcome === 'BOARD_EDIT' ? null : o.modelId, disclosure: o.outcome === 'BOARD_EDIT' ? '' : o.outcome === 'FACTS_ONLY' ? FACTS_DISCLOSURE : AI_ANSWER_DISCLOSURE,
});
export const asJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
