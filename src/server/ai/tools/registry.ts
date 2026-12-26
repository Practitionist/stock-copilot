import type { z } from 'zod';
import type { InstrumentRef } from '../../../contracts/company.ts';
import type { ThesisInput } from '../../../contracts/thesis.ts';
import type { EvidenceLedger } from '../evidence/ledger.ts';
import type { RuntimeTool, StepInfo } from '../runtime/port.ts';
import type { AiDeps } from '../types.ts';
import type { BoardDesk } from '../board/desk.ts';

/** Fixed when the run starts, from the session and the request. No tool accepts a user id. */
export interface ToolContext {
  userId: string;
  allowEmbedding: boolean;
  includePortfolio: boolean;
  question: string;
  /** The person's documents this question goes to. A search stays inside them unless it names another company. */
  documents?: readonly { id: string; instrumentId: string | null }[];
  deps: AiDeps;
  ledger: EvidenceLedger;
  /** A drafted thesis is only held here. Nothing is saved until the user confirms it on screen. */
  draft: { thesis: ThesisInput | null };
  /** The board of this conversation. Absent where nothing may be drawn, such as the workers of a memo. */
  board?: BoardDesk;
  /** The second reader that finished answers get, for words that go on the board. */
  freeOfAdvice?(text: string): Promise<boolean>;
  onProgress(stage: 'reading' | 'calculating', label: string): void;
  onStep(step: StepInfo): void;
}
/** `public` reads market data and shared filings. `user` also reads the session user's own saved work. */
export type ToolScope = 'public' | 'user';
export interface ToolDefinition<S extends z.ZodType = z.ZodType> {
  name: string; description: string; scope: ToolScope; inputSchema: S; timeoutMs: number; maxChars: number;
  execute(input: z.infer<S>, ctx: ToolContext): Promise<string>;
}
export const defineTool = <S extends z.ZodType>(t: ToolDefinition<S>): ToolDefinition => t as unknown as ToolDefinition;

export class ToolInputError extends Error {}

export async function instrumentOrThrow(ctx: ToolContext, id: string): Promise<InstrumentRef> {
  const i = await ctx.deps.market.getInstrument(id);
  if (!i) throw new ToolInputError(`No company has the id "${id.slice(0, 40)}". Call resolveCompany first.`);
  return i;
}

/** Adds the time limit, size cap and error handling every tool shares. */
export function bindTools(definitions: readonly ToolDefinition[], ctx: ToolContext): RuntimeTool[] {
  return definitions.map((t) => ({
    name: t.name, description: t.description, inputSchema: t.inputSchema,
    async execute(raw, signal) {
      const started = Date.now();
      let timer: NodeJS.Timeout | undefined;
      try {
        const parsed = t.inputSchema.safeParse(raw);
        if (!parsed.success) throw new ToolInputError(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
        const stop = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new ToolInputError('This took too long. Try a narrower request.')), t.timeoutMs);
          signal.addEventListener('abort', () => reject(new ToolInputError('Cancelled.')), { once: true });
        });
        const text = await Promise.race([t.execute(parsed.data, ctx), stop]);
        ctx.onStep({ type: 'tool', name: t.name, durationMs: Date.now() - started });
        return text.length > t.maxChars ? `${text.slice(0, text.lastIndexOf('\n', t.maxChars) + 1 || t.maxChars)}[result cut]` : text;
      } catch (error) {
        const expected = error instanceof ToolInputError;
        ctx.onStep({ type: 'tool', name: t.name, durationMs: Date.now() - started, error: expected ? 'tool_input' : error instanceof Error ? error.name : 'unknown' });
        return expected ? `Error: ${error.message}` : 'Error: this data could not be loaded right now.';
      } finally { clearTimeout(timer); }
    },
  }));
}
