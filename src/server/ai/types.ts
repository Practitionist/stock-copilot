import type { FilingService, FinanceEngine, MarketService } from '../../contracts/services.ts';
import type { InstrumentRef } from '../../contracts/company.ts';
import type { ClaimView } from '../../contracts/thesis.ts';
import type { AgentRuntime } from './runtime/port.ts';

/** The user's own saved work, read for one user id that comes from the session. */
export interface WorkspaceReader {
  getHoldings(userId: string): Promise<{ instrument: InstrumentRef; quantity: number; avgCost: number }[]>;
  getTheses(userId: string, instrumentId?: string): Promise<{ id: string; instrument: InstrumentRef; title: string; status: string; claims: Pick<ClaimView, 'text' | 'status'>[] }[]>;
}
export interface AiDeps {
  market: MarketService;
  filings: FilingService;
  finance: Pick<FinanceEngine, 'calculate' | 'calculations'>;
  workspace: WorkspaceReader;
  runtime: AgentRuntime;
  /** A second model reads the finished answer for advice the word list missed. On in production, off in most tests. */
  adviceCheck?: boolean;
}
