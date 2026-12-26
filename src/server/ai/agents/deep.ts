import { z } from 'zod';
import { PLAN_LIMITS, planSectionSchema, type PlanSection, type ResearchPlan } from '../../../contracts/plan.ts';
import { LIMITS } from '../config.ts';
import { ANSWER_FORMAT, ASKS_ADVICE, BOARD, PLANNER, REFRAME, SYSTEM, WORKER, WRITER } from '../prompts/index.ts';
import { workerTools, writerTools } from '../tools/index.ts';
import { CODE_GAPS } from '../validation/uncited.ts';
import { checkText, isSafeUncited } from '../validation/answer.ts';
import { draftSchema, outputOf, type AgentOutput } from './draft.ts';
import { cannotDo, canShow, toldByCode, whatWeHold, withEveryStep, type StepResult } from './report.ts';
import type { CopilotSession } from './session.ts';

export const planSchema = z.object({ steps: z.array(z.string().max(PLAN_LIMITS.stepChars)).min(1).max(PLAN_LIMITS.maxSteps), sections: z.array(planSectionSchema).max(8) });
export type Plan = Pick<ResearchPlan, 'steps' | 'sections'>;
export const findingsSchema = z.object({ findings: z.array(z.object({ text: z.string().max(600), citationIds: z.array(z.string().max(8)).max(8) })).max(8), gaps: z.array(z.string().max(300)).max(5) });

/** Steps written by code. They fill a plan that came back too short, and stand in when the planner fails. */
const USUAL_STEPS = ['Look up the reported figures for the last few years', 'Read what the latest annual report says about this', 'Check the accounts for warning signs', 'Read what an earlier report said, to see what changed', 'See which figures moved most from one year to the next'];
const USUAL_SECTIONS: PlanSection[] = ['tiles', 'chart', 'redFlags', 'quotes'];

/**
 * What the report will look at. Null only when the run was stopped. The words are checked like any other uncited text: no
 * figures and no advice. And whatever the planner wishes for, a step or a part of the board that we cannot do is left out.
 */
export async function planMemo(session: CopilotSession): Promise<Plan | null> {
  const { input, ledger } = session;
  input.onProgress('planning', 'Writing a plan for the report');
  const held = await whatWeHold(session);
  const { output, stop } = await session.call('deep.planner', [SYSTEM, PLANNER], held ? `${session.brief()}\n\nWHAT WE HOLD\n${held.lines.join('\n')}` : session.brief(), planSchema, LIMITS.planner);
  if (stop === 'cancelled' || input.signal.aborted) return null;
  const steps = [...new Set((output?.steps ?? []).map((s) => s.trim()).filter((s) => s.length >= 5 && isSafeUncited(s, ledger) && !cannotDo(s, held)))];
  for (const s of USUAL_STEPS) if (steps.length < PLAN_LIMITS.minSteps && !cannotDo(s, held)) steps.push(s);
  const sections = [...new Set(output?.sections ?? [])].filter((s) => canShow(s, held));
  return { steps, sections: sections.length ? sections : USUAL_SECTIONS.filter((s) => canShow(s, held)) };
}

export interface ReportOutput extends AgentOutput { /** What came of each step. */ steps?: StepResult[]; /** False when only the findings are there, without a write-up. */ written?: boolean }
/** The approved plan, then workers in parallel, one for each step, then one writer that sees only checked findings. */
export async function runDeep(session: CopilotSession): Promise<ReportOutput> {
  const { input, ledger } = session;
  const plan = input.plan ?? await planMemo(session);
  if (!plan) return { answer: null, failure: 'cancelled' };
  // The person may have added a step of their own that we cannot do.
  const held = await whatWeHold(session);
  let failure: string | null = null;
  const steps = await Promise.all(plan.steps.map(async (step): Promise<StepResult & { gaps: string[] }> => {
    const why = cannotDo(step, held), theirs = input.plan?.own?.includes(step) ?? false;
    if (why) return { step, findings: [], why, gaps: [], theirs };
    const { output, stop } = await session.call('deep.worker', [SYSTEM, WORKER], `${session.brief()}\n\nYour task:\n- ${step}`, findingsSchema, LIMITS.worker, { tools: workerTools(session.toolContext) });
    if (stop === 'cancelled' || input.signal.aborted) return { step, findings: [], why: 'the research for it did not finish', gaps: [] };
    if (!output) failure ??= stop;
    const all = output?.findings ?? [], passed = all.filter((f) => checkText({ where: 'finding', text: f.text, citationIds: f.citationIds, requireCitation: true }, ledger).length === 0);
    const findings = [...passed, ...await toldByCode(step, all.filter((f) => !passed.includes(f)), passed, session)];
    if (!output) return { step, findings, why: findings.length ? null : 'the research for it did not finish', gaps: [] };
    return { step, findings, why: findings.length ? null : output.findings.length ? 'what it found did not pass our checks' : 'it found nothing in our sources', gaps: output.gaps, theirs: theirs && !output.findings.length && !findings.length };
  }));
  if (input.signal.aborted) return { answer: null, failure: 'cancelled' };

  // Two steps can find the same.
  const findings = [...new Map(steps.flatMap((s) => s.findings).map((f) => [f.text, f])).values()];
  if (!findings.length) return { answer: null, failure: failure ?? 'no_findings', steps };
  const gaps = steps.flatMap((s) => [...s.gaps, ...(s.why ? [`Not done: ${s.step}`] : [])]);

  input.onProgress('writing', 'Writing the memo');
  const used = new Set(findings.flatMap((f) => f.citationIds));
  const message = [
    session.briefWithBoard(), `PLAN\n${plan.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\nBoard parts: ${plan.sections.join(', ')}`, 'FINDINGS', ...findings.map((f) => `- ${f.text} [${f.citationIds.join(', ')}]`),
    `GAPS\n${gaps.map((g) => `- ${g}`).join('\n') || 'none'}`, ledger.render(used),
  ].join('\n\n');
  const written = await session.call('deep.writer', [SYSTEM, WRITER, ...(input.board ? [BOARD] : []), ANSWER_FORMAT, ASKS_ADVICE, ...(input.reframe ? [REFRAME] : [])], message, draftSchema, LIMITS.writer, input.board ? { tools: writerTools(session.toolContext) } : {});
  if (written.output) {
    const out = outputOf(written.output);
    return { ...out, answer: withEveryStep(out.answer, steps, ledger.facts), steps, written: true };
  }
  if (written.stop === 'cancelled') return { answer: null, failure: 'cancelled' };
  // The findings already passed the checker, so they can be shown even if the writer failed.
  return {
    failure: null, steps, written: false,
    answer: { headline: findings[0].text, headlineCitationIds: findings[0].citationIds, sections: [{ title: 'What the research found', blocks: findings }], gaps: [...steps.flatMap((x) => x.gaps), CODE_GAPS.noWriteUp], followUps: [] },
  };
}
