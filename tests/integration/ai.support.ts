import type { AskRequest, CopilotEvent, MessageContent } from '@/contracts';
import { randomUUID } from 'node:crypto';
import { seedCatalogue, signUp, type Person } from './auth.support.ts';
import { db } from '@/server/db';
import { createAiService } from '@/server/ai/service';
import { fakeDeps, INSTRUMENTS } from '@/server/ai/testing/fixtures';
import { mockRuntime } from '@/server/ai/testing/mock-model';
import type { AiDeps } from '@/server/ai/types';

export { fakeDeps, mockRuntime };
/** The made-up companies from the fixtures, as rows, so foreign keys hold. */
export async function seedInstruments() {
  await seedCatalogue();
  await db.instrument.createMany({ skipDuplicates: true, data: INSTRUMENTS.map(({ id, exchange, symbol, name, country, currency, entityType, sector, coverage }) => ({ id, exchange, symbol, name, country, currency, entityType, sector, coverage })) });
}
export async function investor(consent = true): Promise<Person> {
  const p = await signUp('ai');
  await db.consentRecord.create({ data: { userId: p.id, purpose: 'AI_PROCESSING', granted: consent, noticeVersion: 'test' } });
  return p;
}
export const question = (over: Partial<AskRequest> = {}): AskRequest => ({ question: 'Why did ROCE fall?', depth: 'quick', instrumentIds: ['NSE:EXAMPLE'], includePortfolio: false, idempotencyKey: randomUUID(), ...over });
export const getRoce = { tools: [{ name: 'getFacts', input: { instrumentId: 'NSE:EXAMPLE', metricKeys: ['roce'], periods: 2 } }] };
export const goodAnswer = { json: { headline: 'ROCE was 21.4% in the latest year.', headlineCitationIds: ['f1'], sections: [{ title: 'Returns', blocks: [{ text: 'ROCE was 21.4%, against 23.1% a year earlier.', citationIds: ['f1', 'f2'] }] }], gaps: [], followUps: [] } };

export async function ask(userId: string, request: AskRequest, options: { deps?: AiDeps; configured?: boolean; signal?: AbortSignal; onEvent?: (e: CopilotEvent) => void } = {}) {
  const events: CopilotEvent[] = [];
  const service = createAiService({ deps: () => options.deps ?? fakeDeps(), configured: () => options.configured ?? true });
  await service.ask({ userId, request, signal: options.signal ?? new AbortController().signal, emit: (e) => { events.push(e); options.onEvent?.(e); } });
  const done = events.find((e) => e.type === 'done');
  const started = events.find((e) => e.type === 'started');
  return { events, message: (done?.message ?? null) as MessageContent | null, runId: started?.runId ?? '', conversationId: started?.conversationId ?? '' };
}
export const debits = (runId: string) => db.usageEntry.groupBy({ by: ['kind'], where: { runId }, _sum: { delta: true } }).then((rows) => Object.fromEntries(rows.map((r) => [r.kind, r._sum.delta])));
