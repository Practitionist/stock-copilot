'use client';
import { AnswerMessageView } from '@/features/copilot/message';
import type { TestQuestionView } from '@/server/test-questions';

/** The answer the way a customer reads it, without the questions to ask next. */
export function TestAnswer({ answer }: { answer: NonNullable<TestQuestionView['answer']> }) {
  return <AnswerMessageView message={{ ...answer, answer: { ...answer.answer, followUps: [] } }} plainWords={false} onFollowUp={() => undefined} onShow={null} />;
}
