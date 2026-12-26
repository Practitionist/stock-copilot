import 'server-only';
import { z } from 'zod';
import type { Citation, FilingSummary } from '@/contracts';
import { AppError } from '@/server/lib/errors';
import { defaultDeps } from '../deps';
import { EvidenceLedger } from '../evidence/ledger';
import { DIFF_EXPLAIN } from '../prompts';
import { runTask } from '../task';
import type { AiDeps } from '../types';
import { checkText } from '../validation/answer';
import { diffFilings, type FilingDiff } from './filing-diff';

export interface FilingDiffView { older: FilingSummary; newer: FilingSummary; diff: FilingDiff; explanation: { text: string; citationIds: string[] }[]; citations: Citation[]; explanationUnavailable: string | null }
const explainSchema = z.object({ points: z.array(z.object({ text: z.string().max(500), citationIds: z.array(z.string().max(8)).min(1).max(6) })).max(8) });
/** Sections shown on screen are capped; the totals always cover everything. */
const MAX_PER_SECTION = 40;

/** The comparison is computed by code. With `explain`, AI adds checked, cited comments on what matters. */
export async function compareFilings(input: { userId: string; olderFilingId: string; newerFilingId: string; explain: boolean; signal?: AbortSignal }, deps: AiDeps = defaultDeps(), configured?: boolean): Promise<FilingDiffView> {
  const [before, after] = await Promise.all([input.olderFilingId, input.newerFilingId].map((id) => deps.filings.getChunks(id, input.userId)));
  if (!before.length || !after.length) throw new AppError('NOT_FOUND', 'We could not find readable text for both documents.');
  const [older, newer] = [before[0].filing, after[0].filing];
  const full = diffFilings(before, after);
  const diff: FilingDiff = { ...full, sections: full.sections.filter((s) => s.added.length + s.removed.length + s.changed.length > 0).map((s) => ({ ...s, added: s.added.slice(0, MAX_PER_SECTION), removed: s.removed.slice(0, MAX_PER_SECTION), changed: s.changed.slice(0, MAX_PER_SECTION) })) };
  const base = { older, newer, diff, explanation: [], citations: [] };
  if (!input.explain) return { ...base, explanationUnavailable: null };

  const ledger = new EvidenceLedger();
  const chunks = new Map([...before, ...after].map((c) => [c.chunkId, c]));
  const lines: string[] = [];
  const add = (label: string, s: { chunkId: string; text: string }) => {
    const chunk = chunks.get(s.chunkId);
    const stored = chunk && ledger.addPassage({ ...chunk, chunkId: `${s.chunkId}#${label}:${s.text.slice(0, 60)}`, text: s.text });
    if (stored) lines.push(`${label}\n${ledger.passageBlock(stored)}`);
  };
  for (const s of diff.sections) {
    s.changed.slice(0, 5).forEach((c) => { add('BEFORE', c.before); add('AFTER', c.after); });
    s.added.slice(0, 4).forEach((x) => add('ADDED', x));
    s.removed.slice(0, 4).forEach((x) => add('REMOVED', x));
    if (lines.length > 60) break;
  }
  if (!lines.length) return { ...base, explanationUnavailable: 'Nothing changed between these documents.' };
  const result = await runTask({
    kind: 'FILING_DIFF', purpose: 'filing.diff', prompt: DIFF_EXPLAIN, message: lines.join('\n'), output: explainSchema, runtime: deps.runtime, userId: input.userId, signal: input.signal, configured,
    auditInput: { olderFilingId: older.id, newerFilingId: newer.id }, reads: [older, newer].flatMap((f) => (f.isUpload ? [f.id] : [])),
  });
  if (!result.ok) return { ...base, explanationUnavailable: result.text };
  const explanation = result.output.points.filter((p) => checkText({ where: '', text: p.text, citationIds: p.citationIds, requireCitation: true }, ledger).length === 0);
  return { ...base, explanation, citations: ledger.citations(explanation), explanationUnavailable: explanation.length ? null : 'The AI’s comments did not match the documents, so we left them out.' };
}
