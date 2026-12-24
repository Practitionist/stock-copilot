import 'server-only';
import { db } from '@/server/db';
import { lockRun, type RunRef } from './ownership';
import type { StepInfo } from './runtime/port';

/**
 * Collects the steps of one run and writes them in one go. Names, times and token counts only:
 * questions, tool inputs and answers stay on the AiRun row, which the user can export and delete.
 */
export class StepRecorder {
  private readonly rows: StepInfo[] = [];
  constructor(private readonly run: RunRef) {}
  readonly add = (step: StepInfo) => { this.rows.push(step); };
  get costMicroUsd() { return this.rows.reduce((t, s) => t + (s.costMicroUsd ?? 0), 0); }

  /** False when the run no longer belongs to its user; then nothing is written. */
  async flush(): Promise<boolean> {
    if (!this.rows.length) return true;
    return db.$transaction(async (tx) => {
      if (!(await lockRun(tx, this.run))) return false;
      if (this.rows.length) await tx.aiRunStep.createMany({
        skipDuplicates: true,
        data: this.rows.map((s, i) => ({
          runId: this.run.id, ordinal: i + 1, type: s.name === 'repair' ? 'repair' : s.name === 'deep.worker' ? 'worker' : s.type, name: s.name, durationMs: s.durationMs,
          inputTokens: s.inputTokens, outputTokens: s.outputTokens, error: s.error, output: s.modelId ? { modelId: s.modelId, costMicroUsd: s.costMicroUsd ?? 0 } : undefined,
        })),
      });
      return true;
    });
  }
}
