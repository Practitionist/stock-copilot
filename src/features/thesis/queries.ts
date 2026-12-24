import 'server-only';
import type { ThesisInput, ThesisView } from '@/contracts';
import { aiService, getOwnRun } from '@/server/ai';
import { AppError } from '@/server/lib/errors';
import { hasConsent } from '@/server/privacy';
import { getThesis } from '@/server/thesis';

const nullIfMissing = (e: unknown): null => { if (e instanceof AppError && e.code === 'NOT_FOUND') return null; throw e; };
export const findThesis = (userId: string, id: string): Promise<ThesisView | null> => getThesis(userId, id).catch(nullIfMissing);

export const toInputClaims = (thesis: ThesisView): ThesisInput['claims'] => thesis.claims.map((c) => (
  c.kind === 'METRIC' && c.metricKey && c.operator && c.threshold !== null
    ? { kind: 'METRIC', text: c.text, metricKey: c.metricKey, operator: c.operator as 'GTE' | 'LTE' | 'GT' | 'LT', threshold: c.threshold, periodType: c.periodType ?? 'ANNUAL' }
    : { kind: 'TEXT', text: c.text }));

export const aiReady = async (userId: string): Promise<boolean> => aiService.status().configured && (await hasConsent(userId, 'AI_PROCESSING'));

/** What an answer can hand over to a new thesis: a draft if the copilot made one, otherwise its one-line conclusion. */
export async function startFromRun(userId: string, runId: string): Promise<{ title: string; summary: string; claims: ThesisInput['claims'] } | null> {
  const run = await getOwnRun(userId, runId).catch(nullIfMissing);
  if (run?.message?.type !== 'answer') return null;
  const { answer, outcome } = run.message;
  if (run.thesisDraft) return { title: run.thesisDraft.title, summary: run.thesisDraft.summary, claims: run.thesisDraft.claims };
  return { title: '', summary: outcome === 'FACTS_ONLY' || outcome === 'DECLINED' || outcome === 'BOARD_EDIT' ? '' : answer.headline, claims: [] };
}
