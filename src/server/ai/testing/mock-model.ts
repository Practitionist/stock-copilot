import { MockLanguageModelV4 } from 'ai/test';
import { createAiSdkRuntime } from '../runtime/ai-sdk.ts';

/** One scripted reply. The real AI SDK loop, tool calls and schema checks all run around it. */
export type Reply = { json: unknown } | { text: string } | { tools: { name: string; input: unknown }[] } | { error: Error };
type GenerateResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
const usage = (input: number, output: number): GenerateResult['usage'] => ({ inputTokens: { total: input, noCache: input, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: output, text: output, reasoning: undefined } });

/** A draft has to say whether advice was asked for. Scripts that are not about that need not write it. */
const withVerdict = (json: unknown) => (typeof json === 'object' && json !== null && 'headline' in json ? { asksForAdvice: false, ...json } : json);

export function scriptedModel(replies: Reply[] | ((call: number, prompt: string) => Reply), tokens = { input: 1000, output: 200 }) {
  let call = 0;
  const seen: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt);
      seen.push(prompt);
      const reply = Array.isArray(replies) ? replies[Math.min(call, replies.length - 1)] : replies(call, prompt);
      call += 1;
      if ('error' in reply) throw reply.error;
      if ('tools' in reply) return { content: reply.tools.map((t, i) => ({ type: 'tool-call' as const, toolCallId: `c${call}-${i}`, toolName: t.name, input: JSON.stringify(t.input) })), finishReason: { unified: 'tool-calls', raw: undefined }, usage: usage(tokens.input, tokens.output), warnings: [] };
      return { content: [{ type: 'text' as const, text: 'json' in reply ? JSON.stringify(withVerdict(reply.json)) : reply.text }], finishReason: { unified: 'stop', raw: undefined }, usage: usage(tokens.input, tokens.output), warnings: [] };
    },
  });
  return { model, seen, calls: () => call };
}
export function mockRuntime(replies: Parameters<typeof scriptedModel>[0], options: { fallback?: Reply[]; tokens?: { input: number; output: number } } = {}) {
  const primary = scriptedModel(replies, options.tokens);
  const fallback = options.fallback ? scriptedModel(options.fallback, options.tokens) : null;
  return {
    primary, fallback,
    runtime: createAiSdkRuntime({ primary: (tier) => ({ id: tier === 'quick' ? 'anthropic/claude-haiku-5.5' : 'anthropic/claude-sonnet-5.6', model: primary.model }), fallback: () => (fallback ? { id: 'google/gemini-3.8-flash', model: fallback.model } : null) }),
  };
}
