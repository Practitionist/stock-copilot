import { LIMITS } from '../config.ts';
import { ANSWER_FORMAT, ASKS_ADVICE, BOARD, MANY_COMPANIES, QUICK, REFRAME, SYSTEM } from '../prompts/index.ts';
import { quickTools } from '../tools/index.ts';
import { gatherMany, needsNoTools } from './many.ts';
import { draftSchema, outputOf, type AgentOutput } from './draft.ts';
import type { CopilotSession } from './session.ts';

export async function runQuick(session: CopilotSession): Promise<AgentOutput> {
  session.input.onProgress('reading', 'Looking for the evidence');
  const many = session.input.many ? gatherMany(session) : null, bare = many !== null && needsNoTools(session.input.question, session.input.many!);
  const prompts = [SYSTEM, QUICK, ...(many ? [MANY_COMPANIES] : session.input.board ? [BOARD] : []), ANSWER_FORMAT, ASKS_ADVICE, ...(session.input.reframe ? [REFRAME] : [])];
  const result = await session.call('quick.agent', prompts, many ? `${session.brief()}\n\n${many}` : session.briefWithBoard(), draftSchema, LIMITS.quick, { tools: bare ? [] : quickTools(session.toolContext).filter((t) => !many || t.name !== 'editBoard'), withHistory: true, lookFirst: !many });
  return result.output ? outputOf(result.output) : { answer: null, failure: result.stop };
}
