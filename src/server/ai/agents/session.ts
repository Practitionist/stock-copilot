import type { Many } from './many.ts';
import { z } from 'zod';
import type { InstrumentRef } from '../../../contracts/company.ts';
import type { ResearchPlan } from '../../../contracts/plan.ts';
import { LIMITS, RUN_CEILING } from '../config.ts';
import { EvidenceLedger } from '../evidence/ledger.ts';
import { safeLabel } from '../evidence/untrusted.ts';
import { composeInstructions, refs, type Prompt } from '../prompts/index.ts';
import type { AgentResult, PromptRef, RunLimits, RuntimeTool, StepInfo } from '../runtime/port.ts';
import type { ToolContext } from '../tools/index.ts';
import type { AiDeps } from '../types.ts';
import type { AskedDocument } from '../../../contracts/document.ts';
import { describeDocuments } from './documents.ts';
import type { BoardDesk } from '../board/desk.ts';
import { ADVICE_CHECK } from '../prompts/index.ts';

export type ProgressStage = 'planning' | 'reading' | 'calculating' | 'writing' | 'checking' | 'repairing';
export interface CopilotInput {
  /** Whether the question may be sent to an AI provider to search by meaning. */
  allowEmbedding: boolean;
  runId: string; userId: string; question: string; depth: 'quick' | 'deep';
  instruments: InstrumentRef[]; includePortfolio: boolean; reframe: boolean;
  history: { role: 'user' | 'assistant'; content: string }[];
  /** Companies the question names, also those we have no accounts of. */
  named?: InstrumentRef[];
  /** Names in the question that are no company of our list, such as "HDFC Life". */
  unlisted?: string[];
  /** Words of the question that may be such a name. */
  strangers?: string[];
  /** Set when it compares many companies at once. Their figures are fetched and drawn before a model is asked. */
  many?: Many;
  /** Companies of the conversation in the order they came up, when the question names none. */
  recent?: InstrumentRef[];
  /** The person's own documents this question goes to first, oldest first. */
  documents?: AskedDocument[];
  /** Titles of the reader's own documents, when they speak of one. */
  ownDocuments?: string[];
  lens: { slug: string; version: number; title: string; body: string } | null;
  /** The board beside the chat, when this run may change it. */
  board?: BoardDesk;
  /** The plan the person approved, for a full report. */
  plan?: Pick<ResearchPlan, 'steps' | 'sections'> & { /** Steps in the person's own words. */ own?: readonly string[] };
  signal: AbortSignal;
  onProgress(stage: ProgressStage, label: string): void;
  onStep(step: StepInfo): void;
}

/** One run's shared state: evidence, money spent, prompts used. */
export class CopilotSession {
  readonly ledger = new EvidenceLedger();
  readonly draft: ToolContext['draft'] = { thesis: null };
  readonly usage = { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };
  readonly promptRefs = new Map<string, PromptRef>();
  modelId: string | null = null;
  /** All of the asked documents is in the evidence. */
  readWhole = false;
  private readonly deadline: number;

  constructor(readonly input: CopilotInput, readonly deps: AiDeps) {
    this.deadline = Date.now() + RUN_CEILING[input.depth].timeoutMs;
    this.ledger.setUserCompanies(input.instruments);
    this.ledger.aboutDocuments = Boolean(input.documents?.length);
    for (const c of [...(input.board?.onBoard ?? []), ...(input.recent ?? []), ...(input.named ?? [])]) this.ledger.addCompany(c);
    // Known to the checker as companies of their own, so that no figure of a sister company can be given to them.
    for (const name of input.unlisted ?? []) this.ledger.nameCompany(`not-listed:${name}`, name);
  }

  get timeLeft(): number { return this.deadline - Date.now(); }

  get toolContext(): ToolContext {
    const { userId, allowEmbedding, includePortfolio, question, onProgress, onStep, board, documents } = this.input;
    return { userId, allowEmbedding, includePortfolio, question, deps: this.deps, ledger: this.ledger, draft: this.draft, board, ...(documents?.length ? { documents } : {}), onProgress, onStep, ...(this.deps.adviceCheck ? { freeOfAdvice: (text: string) => this.freeOfAdvice(text) } : {}) };
  }

  /** Runs one model call or loop inside what is left of the run's budget. */
  async call<T>(purpose: string, prompts: readonly Prompt[], message: string, output: z.ZodType<T>, limits: RunLimits, extra: { tools?: RuntimeTool[]; withHistory?: boolean; /** The first step has to fetch something. */ lookFirst?: boolean; /** Small checks always use the cheap model and never see the lens. */ check?: boolean } = {}): Promise<AgentResult<T>> {
    const left = RUN_CEILING[this.input.depth].costMicroUsd - this.usage.costMicroUsd;
    const { timeLeft } = this;
    if (left <= 0 || timeLeft < 1000) return { output: null, stop: 'limit', modelId: null, inputTokens: 0, outputTokens: 0, costMicroUsd: 0, error: 'run_budget' };
    const used = refs(prompts);
    const lens = extra.check ? null : this.input.lens;
    if (lens) used.push({ id: `lens:${lens.slug}`, version: String(lens.version) });
    for (const p of used) this.promptRefs.set(p.id, p);
    const result = await this.deps.runtime.run({
      purpose, model: extra.check ? 'quick' : this.input.depth, instructions: composeInstructions(prompts, lens), output, tools: extra.tools, ...(extra.lookFirst ? { lookFirst: true } : {}),
      messages: [...(extra.withHistory ? this.input.history : []), { role: 'user', content: message }],
      limits: { ...limits, maxCostMicroUsd: Math.min(limits.maxCostMicroUsd, left), timeoutMs: Math.min(limits.timeoutMs, timeLeft) },
      signal: this.input.signal, trace: { runId: this.input.runId, prompts: used }, onStep: this.input.onStep,
    });
    this.usage.inputTokens += result.inputTokens;
    this.usage.outputTokens += result.outputTokens;
    this.usage.costMicroUsd += result.costMicroUsd;
    if (!extra.check) this.modelId = result.modelId ?? this.modelId;
    return result;
  }

  /** A small second model reads for advice that the word list missed. No verdict counts as a bad one. */
  async freeOfAdvice(text: string): Promise<boolean> {
    const verdict = await this.call('advice.check', [ADVICE_CHECK], `ANSWER TEXT\n${text}`, z.object({ advice: z.boolean() }), LIMITS.adviceCheck, { check: true });
    return verdict.output?.advice === false;
  }

  /** The brief with the board, for the agents that may change it. */
  briefWithBoard(): string { return this.input.board ? `${this.input.board.describe()}\n\n${this.brief()}` : this.brief(); }

  /** The question plus what the user selected on screen. */
  brief(): string {
    if (this.input.documents?.length) return `${describeDocuments(this.input.documents)}\n\nQuestion:\n${this.input.question}`;
    const { instruments, question } = this.input;
    const about = instruments.length ? `Companies the user selected:\n${instruments.map((i) => `- ${i.id} | ${safeLabel(i.name, 80)} | ${i.entityType}`).join('\n')}\n\n` : '';
    const recent = this.input.recent?.length ? `This conversation was about, in this order:\n${this.input.recent.map((i) => `- ${i.id} | ${safeLabel(i.name, 80)} | ${i.entityType}`).join('\n')}\n${this.input.instruments.length || this.input.named?.length ? 'The question names a company itself: answer about that one, and bring in one of these only when it points back ("it", "uska", "both", "dono").' : 'The question is about the last one only, unless it says "both" or "dono" or points to an earlier one.'} Earlier answers are not evidence and may be wrong: fetch the figures again, then answer and cite them.\n\n` : '';
    const own = this.input.ownDocuments?.length ? `The reader's own documents: ${this.input.ownDocuments.map((t) => `"${safeLabel(t, 80)}"`).join(', ')}. The question is about what one of them says, so call searchFilings, and cite its passage in the answer.\n\n` : '';
    const absent = this.input.unlisted?.length ? `Not in our list, so we have no figures of them: ${this.input.unlisted.map((n) => `"${safeLabel(n, 60)}"`).join(', ')}. Each is a company of its own. Never answer about it with the figures of a company that has a similar name. Our code tells the reader that it is missing.\n\n` : '';
    const strange = this.input.strangers?.length ? `These words match no company in our list: ${this.input.strangers.map((n) => `"${safeLabel(n, 40)}"`).join(', ')}. If one is the name of a company, that company is what the question is about, not one of this conversation: look it up with resolveCompany, and if it is not found, say only that we do not have it.\n\n` : '';
    return `${about}${recent}${own}${absent}${strange}Question:\n${question}`;
  }
}
