import { z } from 'zod';
import type { Answer } from '../../../contracts/copilot.ts';
import { answerSchema } from '../../../contracts/copilot.ts';
import { LIMITS, MAX_WORKERS } from '../config.ts';
import { ANSWER_FORMAT, BOARD, PLANNER, REFRAME, SYSTEM, WORKER, WRITER } from '../prompts/index.ts';
import { workerTools, writerTools } from '../tools/index.ts';
import { CODE_GAPS } from '../validation/uncited.ts';
import { checkText } from '../validation/answer.ts';
import type { CopilotSession } from './session.ts';

export const planSchema = z.object({ tasks: z.array(z.object({ title: z.string().max(80), question: z.string().max(400) })).min(1).max(MAX_WORKERS) });
export const findingsSchema = z.object({ findings: z.array(z.object({ text: z.string().max(600), citationIds: z.array(z.string().max(8)).max(8) })).max(8), gaps: z.array(z.string().max(300)).max(5) });
export interface AgentOutput { answer: Answer | null; failure: string | null }

/** Planner, then workers split by evidence in parallel, then one writer that sees only checked findings. */
export async function runDeep(session: CopilotSession): Promise<AgentOutput> {
  const { input, ledger } = session;
  input.onProgress('planning', 'Planning the memo');
  const plan = await session.call('deep.planner', [SYSTEM, PLANNER], session.brief(), planSchema, LIMITS.planner);
  if (plan.stop === 'cancelled') return { answer: null, failure: 'cancelled' };
  // Without a plan one worker takes the whole question, which is still useful.
  const tasks = plan.output?.tasks ?? [{ title: 'Whole question', question: input.question }];

  const results = await Promise.all(tasks.map((task) =>
    session.call('deep.worker', [SYSTEM, WORKER], `${session.brief()}\n\nYour task: ${task.title}\n${task.question}`, findingsSchema, LIMITS.worker, { tools: workerTools(session.toolContext) })));
  if (input.signal.aborted) return { answer: null, failure: 'cancelled' };

  const all = results.flatMap((r) => r.output?.findings ?? []);
  const findings = all.filter((f) => checkText({ where: 'finding', text: f.text, citationIds: f.citationIds, requireCitation: true }, ledger).length === 0);
  if (!findings.length) return { answer: null, failure: results.find((r) => !r.output)?.stop ?? 'no_findings' };
  const failedTasks = tasks.filter((_, i) => !results[i].output).length;
  const gaps = [...results.flatMap((r) => r.output?.gaps ?? []), ...(failedTasks ? [CODE_GAPS.unfinished] : [])];

  input.onProgress('writing', 'Writing the memo');
  const used = new Set(findings.flatMap((f) => f.citationIds));
  const message = [
    session.briefWithBoard(), 'FINDINGS', ...findings.map((f) => `- ${f.text} [${f.citationIds.join(', ')}]`),
    `GAPS\n${gaps.map((g) => `- ${g}`).join('\n') || 'none'}`, ledger.render(used),
  ].join('\n\n');
  const written = await session.call('deep.writer', [SYSTEM, WRITER, ...(input.board ? [BOARD] : []), ANSWER_FORMAT, ...(input.reframe ? [REFRAME] : [])], message, answerSchema, LIMITS.writer, input.board ? { tools: writerTools(session.toolContext) } : {});
  if (written.output) return { answer: { ...written.output, gaps: [...new Set([...written.output.gaps, ...(failedTasks ? [gaps[gaps.length - 1]] : [])])] }, failure: null };
  if (written.stop === 'cancelled') return { answer: null, failure: 'cancelled' };
  // The findings already passed the checker, so they can be shown even if the writer failed.
  return {
    failure: null,
    answer: { headline: findings[0].text, headlineCitationIds: findings[0].citationIds, sections: [{ title: 'What the research found', blocks: findings }], gaps: [...gaps, CODE_GAPS.noWriteUp], followUps: [] },
  };
}
