import type { z } from 'zod';

/** Everything the harness needs from an agent runtime. Tools, prompts and screens depend on this, not on a vendor SDK. */
export interface RunLimits { maxSteps: number; maxOutputTokens: number; timeoutMs: number; maxTotalTokens: number; maxCostMicroUsd: number }
export interface RuntimeTool {
  name: string;
  description: string;
  inputSchema: z.ZodType;
  /** Must not throw for expected problems: return text the model can act on. */
  execute(input: unknown, signal: AbortSignal): Promise<string>;
}
export interface PromptRef { id: string; version: string }
export interface StepInfo { type: 'model' | 'tool'; name: string; modelId?: string; durationMs: number; inputTokens?: number; outputTokens?: number; costMicroUsd?: number; error?: string }
export interface AgentRequest<T> {
  /** Used as the trace name. Never put user text here. */
  purpose: string;
  model: 'quick' | 'deep';
  instructions: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  tools?: RuntimeTool[];
  /** The first step must call a tool. Without evidence nothing it writes can be shown. */
  lookFirst?: boolean;
  output: z.ZodType<T>;
  limits: RunLimits;
  signal: AbortSignal;
  trace: { runId: string; prompts: PromptRef[] };
  onStep?: (step: StepInfo) => void;
}
export type StopReason = 'done' | 'limit' | 'no_output' | 'error' | 'cancelled';
export interface AgentResult<T> { output: T | null; stop: StopReason; modelId: string | null; inputTokens: number; outputTokens: number; costMicroUsd: number; error: string | null }
export interface AgentRuntime {
  /** Never throws. Tokens and cost include failed attempts. */
  run<T>(request: AgentRequest<T>): Promise<AgentResult<T>>;
}
