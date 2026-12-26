import { z } from 'zod';
import { boardChangeSchema, boardEventSchema } from './board.ts';
import { citationSchema } from './common.ts';
import { MAX_ASKED_DOCUMENTS } from './document.ts';
import { planApprovalSchema, planMessageSchema } from './plan.ts';

export const askRequestSchema = z.object({
  question: z.string().trim().min(3).max(2000),
  depth: z.enum(['quick', 'deep']).default('quick'),
  conversationId: z.string().max(64).optional(),
  /** Chosen by the browser for a new conversation, so that its address exists before the first reply. */
  newConversationId: z.string().uuid().optional(),
  instrumentIds: z.array(z.string().max(40)).max(5).default([]),
  includePortfolio: z.boolean().default(false),
  /** The person's own documents this question goes to first. */
  documentIds: z.array(z.string().max(64)).max(MAX_ASKED_DOCUMENTS).optional(),
  lensSlug: z.string().max(64).optional(),
  idempotencyKey: z.string().uuid(),
  /** Starts the work of a plan the person approved. However often it is sent, the plan starts one run. */
  plan: planApprovalSchema.optional(),
});
export type AskRequest = z.infer<typeof askRequestSchema>;

export const answerBlockSchema = z.object({ text: z.string(), citationIds: z.array(z.string()) });
export const answerSchema = z.object({
  headline: z.string(), // one-sentence direct answer
  headlineCitationIds: z.array(z.string()),
  sections: z.array(z.object({ title: z.string(), blocks: z.array(answerBlockSchema) })),
  gaps: z.array(z.string()), // what we could not find or removed
  followUps: z.array(z.string()).max(4),
});
export type Answer = z.infer<typeof answerSchema>;

/** Stored in Message.content. */
export const messageContentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('question'), text: z.string(), depth: z.enum(['quick', 'deep']), /** Title of the lens it was asked with. */ guide: z.string().optional() }),
  z.object({
    type: z.literal('answer'), answer: answerSchema, citations: z.array(citationSchema),
    /** BOARD_EDIT: a plain command such as "add Wipro", carried out by code. The headline says what changed. */
    outcome: z.enum(['VERIFIED', 'TRIMMED', 'DECLINED', 'FACTS_ONLY', 'BOARD_EDIT']), charged: z.boolean(), modelLabel: z.string().nullable(), disclosure: z.string(),
    /** Set when this answer changed the board. */
    board: boardChangeSchema.optional(),
    /** Companies the question is about that we hold no accounts of. Their annual report can be added. */
    uncovered: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
    /** Names in the question that are no company of our list. Any company's report can be added as a document. */
    unlisted: z.array(z.string()).optional(),
  }),
  /** What a full report will look at. Nothing is read and nothing is charged until it is approved. */
  planMessageSchema,
  z.object({ type: z.literal('error'), message: z.string(), /** True only for a stopped answer after several free stops in a day. */ charged: z.boolean() }),
]);
export type MessageContent = z.infer<typeof messageContentSchema>;

/** Server-sent events from POST /api/copilot. Draft prose is never sent before validation. */
export const copilotEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started'), runId: z.string(), conversationId: z.string() }),
  z.object({ type: z.literal('progress'), stage: z.enum(['planning', 'reading', 'calculating', 'writing', 'checking', 'repairing']), label: z.string() }),
  /** The board changed. Sent as soon as the change is saved, before the words are written. Can repeat after a reconnect. */
  boardEventSchema,
  /** The plan of a full report is ready and saved. `done` follows with the same message, so a screen may use either. */
  z.object({ type: z.literal('plan'), runId: z.string(), message: planMessageSchema }),
  z.object({ type: z.literal('done'), runId: z.string(), message: messageContentSchema }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
export type CopilotEvent = z.infer<typeof copilotEventSchema>;
