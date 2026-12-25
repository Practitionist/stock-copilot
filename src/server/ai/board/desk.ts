import type { Board, BoardChange, BoardCompany, BoardOperation, BoardPassage } from '../../../contracts/board.ts';
import type { CopilotEvent } from '../../../contracts/copilot.ts';
import { assumptionText, describeChanges } from '../../../lib/board/describe.ts';
import { applyOperations } from '../../../lib/board/reduce.ts';
import { newBoard } from '../../../lib/board/rules.ts';
import { AppError } from '../../lib/errors.ts';
import { safeLabel } from '../evidence/untrusted.ts';

export interface OpenBoard { id: string; version: number; board: Board }
/** What the desk needs from storage. The run and its user are fixed when it is made, so no caller can name another. */
export interface BoardPort {
  load(): Promise<OpenBoard | null>;
  /** Null when the board moved on since `from`, or the run was stopped. `from` is null for the first change in a conversation. */
  save(from: OpenBoard | null, start: Board, change: { operations: BoardOperation[]; board: Board }): Promise<{ id: string; version: number } | null>;
  /** Null when there is nowhere to go. */
  step(direction: 'undo' | 'redo', from: OpenBoard): Promise<number | null>;
  companies(ids: readonly string[]): Promise<Map<string, BoardCompany>>;
  /** Measures with at least one yearly figure, by company. */
  held(ids: readonly string[]): Promise<ReadonlyMap<string, ReadonlySet<string>>>;
  /** Where exact words stand in documents this person may read. */
  locate(refs: readonly { chunkId: string; quote: string }[]): Promise<(BoardPassage | null)[]>;
}
export type DeskResult = { ok: true; changes: string[]; notes: string[] } | { ok: false; problems: string[]; /** Trying again cannot help. */ final?: boolean };

const ATTEMPTS = 4;
const GONE = 'The person deleted this board while you were working.';

/**
 * One run's way to the board. Every change is checked by `applyOperations`, saved as a version and announced at once.
 * If the person changed the board meanwhile, the same changes are checked again on top of theirs.
 */
export class BoardDesk {
  /** Changes made in this run, for the answer. */
  readonly changes: string[] = [];
  /** How many times the model was told no. */
  refusals = 0;
  /** Versions made in this run. */
  saves = 0;
  /** A what-if was put on the board or changed in this run. */
  whatIf = false;
  private readonly known = new Map<string, BoardCompany>();
  private moved = false;
  private constructor(readonly port: BoardPort, private open: OpenBoard | null, private readonly title: string, private readonly emit: (e: CopilotEvent) => void) {}

  static async open(port: BoardPort, title: string, emit: (e: CopilotEvent) => void): Promise<BoardDesk> {
    const desk = new BoardDesk(port, await port.load(), title, emit);
    await desk.learn(desk.board?.companyIds ?? []);
    return desk;
  }

  get board(): Board | null { return this.open?.board ?? null; }
  get companies(): ReadonlyMap<string, BoardCompany> { return this.known; }
  get onBoard(): BoardCompany[] { return (this.board?.companyIds ?? []).flatMap((id) => this.known.get(id) ?? []); }
  /** Kept with the answer. Null when this run left the board alone. */
  get change(): BoardChange | null { return this.open && this.moved ? { boardId: this.open.id, version: this.open.version, changes: this.changes.slice(0, 20) } : null; }

  async learn(ids: readonly string[]): Promise<void> {
    const wanted = ids.filter((id) => !this.known.has(id));
    if (wanted.length) for (const [id, c] of await this.port.companies(wanted)) this.known.set(id, c);
  }

  async apply(operations: readonly BoardOperation[]): Promise<DeskResult> {
    await this.learn(operations.flatMap((op) => (op.op === 'setCompanies' ? op.companyIds : [])));
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const before = this.open;
      const start = before?.board ?? newBoard(this.title);
      const result = applyOperations(start, operations, this.known);
      if (!result.ok) return { ok: false, problems: result.problems.map((p) => (operations.length > 1 ? `Change ${p.index + 1}: ${p.message}` : p.message)) };
      let saved: Awaited<ReturnType<BoardPort['save']>>;
      try { saved = await this.port.save(before, start, result); } catch (e) {
        // The number of boards is limited. That is worth saying, and no reason to lose the answer.
        if (e instanceof AppError) return { ok: false, final: true, problems: [e.message] };
        throw e;
      }
      if (saved) {
        const changes = describeChanges(start, result.operations, this.known);
        this.open = { ...saved, board: result.board };
        this.moved = true;
        this.saves += 1;
        this.whatIf ||= result.operations.some((op) => 'block' in op && op.block.type === 'scenario');
        this.changes.push(...changes);
        this.emit({ type: 'board', boardId: saved.id, from: before?.version ?? 1, version: saved.version, operations: result.operations, changes });
        return { ok: true, changes, notes: result.notes };
      }
      const now = await this.port.load();
      if (before && !now) return { ok: false, final: true, problems: [GONE] };
      if (now?.version === before?.version) break; // nothing moved, so the run itself was closed
      this.open = now;
      await this.learn(now?.board.companyIds ?? []);
    }
    return { ok: false, final: true, problems: ['The board could not be saved.'] };
  }

  async step(direction: 'undo' | 'redo'): Promise<boolean> {
    if (!this.open || await this.port.step(direction, this.open) === null) return false;
    this.open = await this.port.load();
    this.moved = true;
    return this.open !== null;
  }

  /** The board in a few lines, for the model. Titles and notes are other people's words, so they are cleaned. */
  describe(): string {
    const b = this.board;
    if (!b) return 'BOARD: empty. There is no board yet; your first change makes one.';
    const on = b.companyIds.map((id) => `${id} (${safeLabel(this.known.get(id)?.short ?? id, 40)}${this.known.get(id)?.accountsCurrency ? `, reports in ${this.known.get(id)!.accountsCurrency}` : ''})`).join(', ');
    return [
      `BOARD "${safeLabel(b.title, 80)}" | ${b.span.count} ${b.span.periodType === 'ANNUAL' ? 'years' : 'quarters'} | companies: ${on || 'none'}`,
      ...b.blocks.map((x) => {
        const about = 'companyId' in x ? x.companyId : 'companyIds' in x && x.companyIds ? x.companyIds.join(', ') : '';
        const what = 'metricKeys' in x ? `${x.type === 'chart' ? `${x.kind} ` : x.type === 'compare' ? `${x.over} ` : ''}${x.metricKeys.join(', ')}` : x.type === 'statements' ? x.statement : x.type === 'scenario' ? assumptionText(x) : x.type === 'note' ? `"${safeLabel(x.text, 60)}"` : '';
        return `${x.id} ${x.type}${what ? `: ${what}` : ''}${about ? ` | only ${about}` : ''}`;
      }),
    ].join('\n');
  }
}
