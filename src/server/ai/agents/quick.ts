import { answerSchema } from '../../../contracts/copilot.ts';
import { LIMITS } from '../config.ts';
import { ANSWER_FORMAT, BOARD, QUICK, REFRAME, SYSTEM } from '../prompts/index.ts';
import { quickTools } from '../tools/index.ts';
import type { AgentOutput } from './deep.ts';
import type { CopilotSession } from './session.ts';

export async function runQuick(session: CopilotSession): Promise<AgentOutput> {
  session.input.onProgress('reading', 'Looking for the evidence');
  const prompts = [SYSTEM, QUICK, ...(session.input.board ? [BOARD] : []), ANSWER_FORMAT, ...(session.input.reframe ? [REFRAME] : [])];
  const result = await session.call('quick.agent', prompts, session.briefWithBoard(), answerSchema, LIMITS.quick, { tools: quickTools(session.toolContext), withHistory: true });
  return { answer: result.output, failure: result.output ? null : result.stop };
}
