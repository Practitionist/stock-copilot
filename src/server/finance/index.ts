/** Pure and deterministic: no I/O, no environment, no clock, no randomness. Formula catalogue: README.md. */
import type { FinanceEngine } from '../../contracts/services.ts';
import { calculate, calculations } from './calculations.ts';
import { computeMetrics } from './compute.ts';
import { checkIntegrity } from './integrity.ts';
import { detectRedFlags } from './red-flags.ts';
import { dcf } from './valuation/dcf.ts';

export const financeEngine: FinanceEngine = { computeMetrics, checkIntegrity, detectRedFlags, dcf, calculate, calculations };

export { checkPeriodSequence, type SequenceIssue } from './integrity.ts';
export { detectRestatements, RED_FLAG_THRESHOLDS } from './red-flags.ts';
export { REVERSE_DCF_ASSUMPTIONS } from './valuation/assumptions.ts';
export { DCF_LIMITS } from './valuation/dcf.ts';
export { median, ownHistoryPosition, peerPosition, percentileRank, type RangePosition } from './valuation/position.ts';
export { computeTechnicalSeries, computeTechnicalSnapshot, type DailyCandle, type TechnicalSnapshot } from './core/technicals.ts';
