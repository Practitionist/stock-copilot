import { LIMITS } from '../config.ts';
import { ANSWER_FORMAT, ASKS_ADVICE, BOARD, QUICK, REFRAME, SYSTEM } from '../prompts/index.ts';
import { quickTools } from '../tools/index.ts';
import { draftSchema, outputOf, type AgentOutput } from './draft.ts';
import type { CopilotSession } from './session.ts';

export async function runQuick(session: CopilotSession): Promise<AgentOutput> {
  session.input.onProgress('reading', 'Looking for the evidence');
  const prompts = [SYSTEM, QUICK, ...(session.input.board ? [BOARD] : []), ANSWER_FORMAT, ASKS_ADVICE, ...(session.input.reframe ? [REFRAME] : [])];
  const result = await session.call('quick.agent', prompts, session.briefWithBoard(), draftSchema, LIMITS.quick, { tools: quickTools(session.toolContext), withHistory: true, lookFirst: true });
  return result.output ? outputOf(result.output) : { answer: null, failure: result.stop };
}
