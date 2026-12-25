import 'server-only';
import { MAX_ASKED_DOCUMENTS, type DocumentView, type InstrumentRef } from '@/contracts';
import { getDocument } from '@/server/filings';
import { instrumentSelect, toInstrument } from '@/features/company/queries';
import { aiService, getConversation, listConversations } from '@/server/ai';
import { billingService } from '@/server/billing';
import { db } from '@/server/db';
import { incomingFolder, uploadMode } from '@/server/filings/upload-mode';
import { AppError } from '@/server/lib/errors';
import { listActiveLenses } from '@/server/lenses';
import { hasConsent } from '@/server/privacy';
import { ownFigures, withOwn } from '@/server/reports/private-figures';
import type { AskScreenProps } from './ask-screen';

/** With a viewer, a company they have a confirmed report of counts as one we have accounts of. */
export async function instrumentsById(ids: readonly string[], viewerId: string | null = null): Promise<InstrumentRef[]> {
  if (ids.length === 0) return [];
  const [rows, own] = await Promise.all([db.instrument.findMany({ where: { id: { in: [...new Set(ids)] } }, select: instrumentSelect }), ownFigures(viewerId, ids)]);
  const byId = new Map(rows.map((r) => [r.id, withOwn(toInstrument(r), own)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Everything the question box needs that does not depend on the conversation. */
export async function askContext(userId: string): Promise<Pick<AskScreenProps, 'allowance' | 'ai' | 'aiConsent' | 'hasPortfolio' | 'uploadedFor' | 'ownFigures' | 'uploads' | 'plainWords' | 'guides'>> {
  const [allowance, aiConsent, holdings, uploads, reports, preference, guides] = await Promise.all([billingService.getAllowance(userId), hasConsent(userId, 'AI_PROCESSING'), db.holding.count({ where: { portfolio: { userId } }, take: 1 }), db.filing.findMany({ where: { ownerUserId: userId, status: 'INDEXED', instrumentId: { not: null } }, select: { instrumentId: true }, distinct: ['instrumentId'] }), db.filing.findMany({ where: { ownerUserId: userId, instrumentId: { not: null }, figures: { some: {} } }, select: { instrumentId: true }, distinct: ['instrumentId'] }), db.userPreference.findUnique({ where: { userId }, select: { explainLevel: true } }), listActiveLenses()]);
  const { mode, available, maxBytes } = uploadMode();
  return { guides, uploads: available ? { mode, available, maxBytes, pathPrefix: incomingFolder(userId) } : null, allowance, ai: aiService.status(), aiConsent, hasPortfolio: holdings > 0, uploadedFor: uploads.flatMap((u) => u.instrumentId ?? []), ownFigures: reports.flatMap((r) => r.instrumentId ?? []), plainWords: preference?.explainLevel !== 'DETAILED' };
}

/** The person's own documents, in the order given. One that is gone is left out. */
export const documentsForScreen = async (userId: string, ids: readonly string[]): Promise<DocumentView[]> => (await Promise.all([...new Set(ids)].slice(0, MAX_ASKED_DOCUMENTS).map((id) => getDocument(userId, id).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') return null; throw e; })))).filter((d) => d !== null);

/** As long as a run may take before it counts as lost, with a little room. */
const STILL_WORKING_MS = 7 * 60_000;
/** A conversation with the companies its last question was about, so a follow-up keeps them. */
export async function conversationForScreen(userId: string, id: string): Promise<{ conversation: NonNullable<AskScreenProps['conversation']>; companies: InstrumentRef[]; documents: DocumentView[] }> {
  const [c, last] = await Promise.all([
    getConversation(userId, id),
    db.aiRun.findFirst({ where: { conversationId: id, userId, kind: { in: ['QUICK_ANSWER', 'DEEP_MEMO', 'DEEP_PLAN'] } }, orderBy: { createdAt: 'desc' }, select: { input: true } }),
  ]);
  // The answer and the end of its run are saved together, so a question without an answer is still being worked on, unless
  // its server died. Asking the run instead would miss an answer that lands between the two reads.
  // The same goes for a plan that was approved.
  const newest = c.messages.at(-1)?.content;
  const unanswered = !newest || newest.type === 'question' || (newest.type === 'plan' && newest.status === 'APPROVED');
  const input = last?.input && typeof last.input === 'object' && !Array.isArray(last.input) ? last.input : null, saved = input?.instrumentIds, own = input?.documentIds;
  const ids = Array.isArray(saved) ? saved.filter((x): x is string => typeof x === 'string') : c.instrumentId ? [c.instrumentId] : [];
  return {
    companies: await instrumentsById(ids, userId),
    documents: await documentsForScreen(userId, Array.isArray(own) ? own.filter((x): x is string => typeof x === 'string') : []),
    conversation: {
      id: c.id, title: c.title, items: c.messages.map((m) => ({ key: m.id, runId: m.runId, content: m.content })),
      waiting: unanswered && Date.now() - Date.parse(c.updatedAt) < STILL_WORKING_MS,
    },
  };
}
export { listConversations };
