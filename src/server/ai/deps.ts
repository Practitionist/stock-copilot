import 'server-only';
import { db } from '@/server/db';
import { filingService } from '@/server/filings';
import { financeEngine } from '@/server/finance';
import { marketService } from '@/server/market';
import { toRef } from '@/server/market/instruments';
import { keptMarket } from '@/server/market/kept';
import { createAiSdkRuntime } from './runtime/ai-sdk';
import type { AiDeps, WorkspaceReader } from './types';

const instrumentSelect = { id: true, exchange: true, symbol: true, name: true, country: true, currency: true, entityType: true, sector: true, coverage: true } as const;
export const toInstrumentRef = toRef;

const workspace: WorkspaceReader = {
  async getHoldings(userId) {
    const rows = await db.holding.findMany({ where: { portfolio: { userId } }, include: { instrument: { select: instrumentSelect } }, take: 200 });
    return rows.map((h) => ({ instrument: toInstrumentRef(h.instrument), quantity: Number(h.quantity), avgCost: Number(h.avgCost) }));
  },
  async getTheses(userId, instrumentId) {
    const rows = await db.thesis.findMany({
      where: { userId, status: { not: 'ARCHIVED' }, ...(instrumentId ? { instrumentId } : {}) },
      include: { instrument: { select: instrumentSelect }, claims: { orderBy: { ordinal: 'asc' } } }, orderBy: { updatedAt: 'desc' }, take: 20,
    });
    return rows.map((t) => ({ id: t.id, instrument: toInstrumentRef(t.instrument), title: t.title, status: t.status, claims: t.claims.map((c) => ({ text: c.text, status: c.status as never })) }));
  },
};

let cached: AiDeps | undefined;
/** Built on first use, so modules that import each other do not depend on load order. */
export const defaultDeps = (): AiDeps => (cached ??= { market: { ...marketService, getCompany: keptMarket.getCompany, getRedFlags: keptMarket.getRedFlags }, filings: filingService, finance: financeEngine, workspace, runtime: createAiSdkRuntime(), adviceCheck: true });
