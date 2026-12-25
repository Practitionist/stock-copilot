import 'server-only';
import { APICallError, generateText, isStepCount, NoObjectGeneratedError, NoOutputGeneratedError, Output, RetryError, tool, ToolChoiceViolationError, type LanguageModel, type ToolSet } from 'ai';
import { env } from '@/server/env';
import { costMicroUsd } from '../config';
import type { AgentRequest, AgentResult, AgentRuntime, RuntimeTool, StopReason } from './port';

export interface ModelChoice { id: string; model: LanguageModel }
export interface ModelResolver { primary(tier: 'quick' | 'deep'): ModelChoice; fallback(): ModelChoice | null }

/** Plain "creator/model" strings go through the Vercel AI Gateway, the SDK's default provider. */
const gatewayModels: ModelResolver = {
  primary: (tier) => { const id = tier === 'quick' ? env().AI_MODEL_QUICK : env().AI_MODEL_DEEP; return { id, model: id }; },
  fallback: () => { const id = env().AI_MODEL_FALLBACK; return { id, model: id }; },
};

const TOOL_RESULT_CHARS = 14_000;

function toToolSet(tools: readonly RuntimeTool[]): ToolSet {
  return Object.fromEntries(tools.map((t) => [t.name, tool({
    description: t.description, inputSchema: t.inputSchema,
    execute: async (input: unknown, { abortSignal }: { abortSignal?: AbortSignal }) => {
      const text = await t.execute(input, abortSignal ?? new AbortController().signal);
      return text.length > TOOL_RESULT_CHARS ? `${text.slice(0, TOOL_RESULT_CHARS)}\n[result cut: ask for less]` : text;
    },
  })]));
}

/** Provider messages can echo the prompt, so only the error's class name is kept. */
/** About four characters of English per token; filings with many figures run nearer three. */
const CHARS_PER_TOKEN = 3.5;
/** Fast models write about this many tokens a second. */
const OUTPUT_PER_SECOND = 200;
const TOOL_SCHEMA_TOKENS = 3000;
/** A call that was stopped, or whose reply the SDK refused, reports no usage, but the provider bills it. This errs high. */
function estimateUnreported(inFlight: { started: number; inputChars: number }, maxOutputTokens: number, hasTools: boolean) {
  const seconds = (Date.now() - inFlight.started) / 1000;
  return { inputTokens: Math.ceil(inFlight.inputChars / CHARS_PER_TOKEN) + (hasTools ? TOOL_SCHEMA_TOKENS : 0), outputTokens: Math.min(maxOutputTokens, Math.ceil(seconds * OUTPUT_PER_SECOND)) };
}

/** The provider or the gateway turned the request down, so nothing was written. */
const wasRefused = (e: unknown) => APICallError.isInstance(e) || RetryError.isInstance(e) || (e instanceof Error && e.name.startsWith('Gateway'));
const errorName = (e: unknown) => (e instanceof Error ? e.name : 'UnknownError');

/** `price` is another one only in a comparison of models that our price list does not have. */
export function createAiSdkRuntime(models: ModelResolver = gatewayModels, price: typeof costMicroUsd = costMicroUsd): AgentRuntime {
  return {
    async run<T>(req: AgentRequest<T>): Promise<AgentResult<T>> {
      const total = { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };
      const deadline = AbortSignal.timeout(req.limits.timeoutMs);
      const signal = AbortSignal.any([req.signal, deadline]);
      const finish = (stop: StopReason, modelId: string | null, output: T | null, error: string | null): AgentResult<T> => ({ output, stop, modelId, error, ...total });
      const overBudget = (share = 1) => total.costMicroUsd >= req.limits.maxCostMicroUsd * share || total.inputTokens + total.outputTokens >= req.limits.maxTotalTokens * share;

      const attempt = async ({ id, model }: ModelChoice): Promise<{ stop: StopReason; output: T | null; error: string | null }> => {
        let started = Date.now();
        let inFlight: { started: number; inputChars: number } | null = null;
        const count = (inputTokens: number, outputTokens: number, error?: string) => {
          const cost = price(id, inputTokens, outputTokens);
          total.inputTokens += inputTokens; total.outputTokens += outputTokens; total.costMicroUsd += cost;
          req.onStep?.({ type: 'model', name: req.purpose, modelId: id, durationMs: Date.now() - started, inputTokens, outputTokens, costMicroUsd: cost, ...(error ? { error } : {}) });
          started = Date.now();
        };
        try {
          const result = await generateText({
            model, instructions: req.instructions, messages: req.messages, tools: toToolSet(req.tools ?? []),
            output: Output.object({ schema: req.output }),
            reasoning: 'low', maxOutputTokens: req.limits.maxOutputTokens, maxRetries: 1, abortSignal: signal,
            stopWhen: [isStepCount(req.limits.maxSteps), () => overBudget()],
            // The last allowed step must write the answer, so tools are taken away before the ceiling is hit.
            prepareStep: ({ stepNumber, messages }) => {
              inFlight = { started: Date.now(), inputChars: req.instructions.length + JSON.stringify(messages).length };
              return stepNumber >= req.limits.maxSteps - 1 || overBudget(0.7) ? { toolChoice: 'none' as const } : stepNumber === 0 && req.lookFirst && req.tools?.length ? { toolChoice: 'required' as const } : {};
            },
            providerOptions: { gateway: { caching: 'auto', disallowPromptTraining: true } },
            runtimeContext: { runId: req.trace.runId, prompts: req.trace.prompts.map((p) => `${p.id}@${p.version}`).join(',') },
            telemetry: { functionId: req.purpose, recordInputs: false, recordOutputs: false, includeRuntimeContext: { runId: true, prompts: true } },
            onStepEnd: ({ usage }) => {
              inFlight = null;
              count(usage.inputTokens ?? 0, usage.outputTokens ?? 0);
            },
          });
          return { stop: 'done', output: result.output, error: null };
        } catch (error) {
          if (inFlight && (signal.aborted || !wasRefused(error))) {
            const e = estimateUnreported(inFlight, req.limits.maxOutputTokens, Boolean(req.tools?.length));
            count(e.inputTokens, e.outputTokens, signal.aborted ? 'aborted_estimate' : 'unreported_estimate');
          }
          if (req.signal.aborted) return { stop: 'cancelled', output: null, error: null };
          if (deadline.aborted) return { stop: 'limit', output: null, error: 'timeout' };
          if (NoOutputGeneratedError.isInstance(error)) return { stop: overBudget() ? 'limit' : 'no_output', output: null, error: errorName(error) };
          // It was told to look something up first and wrote instead.
          if (NoObjectGeneratedError.isInstance(error) || ToolChoiceViolationError.isInstance(error)) return { stop: 'no_output', output: null, error: errorName(error) };
          return { stop: 'error', output: null, error: errorName(error) };
        }
      };

      if (req.signal.aborted) return finish('cancelled', null, null, null);
      const primary = models.primary(req.model);
      const first = await attempt(primary);
      if (first.stop === 'done' || first.stop === 'cancelled' || first.stop === 'limit') return finish(first.stop, primary.id, first.output, first.error);

      const fallback = models.fallback();
      if (!fallback || fallback.id === primary.id || overBudget()) return finish(first.stop, primary.id, null, first.error);
      const second = await attempt(fallback);
      return finish(second.stop, fallback.id, second.output, second.error);
    },
  };
}
