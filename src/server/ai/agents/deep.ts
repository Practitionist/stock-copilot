import { z } from 'zod';
import type { Answer } from '../../../contracts/copilot.ts';
import { answerSchema } from '../../../contracts/copilot.ts';
import { PLAN_LIMITS, planSectionSchema, type PlanSection, type ResearchPlan } from '../../../contracts/plan.ts';
import { LIMITS, MAX_WORKERS } from '../config.ts';
import { ANSWER_FORMAT, BOARD, PLANNER, REFRAME, SYSTEM, WORKER, WRITER } from '../prompts/index.ts';
import { workerTools, writerTools } from '../tools/index.ts';
import { CODE_GAPS } from '../validation/uncited.ts';
import { checkText, isSafeUncited } from '../validation/answer.ts';
import type { CopilotSession } from './session.ts';

export const planSchema = z.object({ steps: z.array(z.string().max(PLAN_LIMITS.stepChars)).min(1).max(PLAN_LIMITS.maxSteps), sections: z.array(planSectionSchema).max(8) });
export type Plan = Pick<ResearchPlan, 'steps' | 'sections'>;
export const findingsSchema = z.object({ findings: z.array(z.object({ text: z.string().max(600), citationIds: z.array(z.string().max(8)).max(8) })).max(8), gaps: z.array(z.string().max(300)).max(5) });
export interface AgentOutput { answer: Answer | null; failure: string | null }

/** Steps written by code. They fill a plan that came back too short, and stand in when the planner fails. */
const USUAL_STEPS = ['Look up the reported figures for the last few years', 'Read what the latest annual report says about this', 'Check the accounts for warning signs', 'Read what an earlier report said, to see what changed'];
const USUAL_SECTIONS: PlanSection[] = ['tiles', 'chart', 'redFlags', 'quotes'];

/** What the report will look at. Null only when the run was stopped. The words are checked like any other uncited text: no figures and no advice. */
export async function planMemo(session: CopilotSession): Promise<Plan | null> {
  const { input, ledger } = session;
  input.onProgress('planning', 'Writing a plan for the report');
  const { output, stop } = await session.call('deep.planner', [SYSTEM, PLANNER], session.brief(), planSchema, LIMITS.planner);
  if (stop === 'cancelled' || input.signal.aborted) return null;
  const steps = [...new Set((output?.steps ?? []).map((s) => s.trim()).filter((s) => s.length >= 5 && isSafeUncited(s, ledger)))];
  for (const s of USUAL_STEPS) if (steps.length < PLAN_LIMITS.minSteps) steps.push(s);
  const sections = [...new Set(output?.sections ?? [])];
  return { steps, sections: sections.length ? sections : USUAL_SECTIONS };
}
/** One researcher for each step. With more steps than researchers, the last one takes two. */
const tasksOf = (steps: readonly string[]): string[][] => steps.reduce<string[][]>((all, s) => { if (all.length < MAX_WORKERS) all.push([s]); else all[all.length - 1].push(s); return all; }, []);

/** The approved plan, then workers in parallel, one for each step, then one writer that sees only checked findings. */
export async function runDeep(session: CopilotSession): Promise<AgentOutput> {
  const { input, ledger } = session;
  const plan = input.plan ?? await planMemo(session);
  if (!plan) return { answer: null, failure: 'cancelled' };
  const tasks = tasksOf(plan.steps);

  const results = await Promise.all(tasks.map((task) =>
    session.call('deep.worker', [SYSTEM, WORKER], `${session.brief()}\n\nYour task:\n${task.map((s) => `- ${s}`).join('\n')}`, findingsSchema, LIMITS.worker, { tools: workerTools(session.toolContext) })));
  if (input.signal.aborted) return { answer: null, failure: 'cancelled' };

  const all = results.flatMap((r) => r.output?.findings ?? []);
  const findings = all.filter((f) => checkText({ where: 'finding', text: f.text, citationIds: f.citationIds, requireCitation: true }, ledger).length === 0);
  if (!findings.length) return { answer: null, failure: results.find((r) => !r.output)?.stop ?? 'no_findings' };
  const failedTasks = tasks.filter((_, i) => !results[i].output).length;
  const gaps = [...results.flatMap((r) => r.output?.gaps ?? []), ...(failedTasks ? [CODE_GAPS.unfinished] : [])];

  input.onProgress('writing', 'Writing the memo');
  const used = new Set(findings.flatMap((f) => f.citationIds));
  const message = [
    session.briefWithBoard(), `PLAN\n${plan.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\nBoard parts: ${plan.sections.join(', ')}`, 'FINDINGS', ...findings.map((f) => `- ${f.text} [${f.citationIds.join(', ')}]`),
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
