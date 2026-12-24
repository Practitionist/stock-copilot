import { balance } from './balance.ts';
import type { MetricFormula } from './calc.ts';
import { cash } from './cash.ts';
import { forensic } from './forensic.ts';
import { growth } from './growth.ts';
import { lender } from './lender.ts';
import { profitability } from './profitability.ts';
import { valuation } from './valuation.ts';

/** Computed from statements. Labels, units and which businesses a metric applies to live in the contract (METRICS). */
export const STATEMENT_FORMULAS: ReadonlyMap<string, MetricFormula> = new Map(
  [growth, profitability, cash, balance, valuation, forensic, lender].flatMap((group) => Object.entries(group)),
);

export type HoldingField = 'promoterPct' | 'promoterPledgedPct';
/** Reported directly in shareholding filings, so there is nothing to calculate. */
export const SHAREHOLDING_FORMULAS: ReadonlyMap<string, { version: string; formula: string; field: HoldingField }> = new Map([
  ['promoter_holding', { version: 'shareholding@1', formula: 'Reported promoter share of the company', field: 'promoterPct' }],
  ['promoter_pledge', { version: 'shareholding@1', formula: 'Reported pledged share of the promoter holding', field: 'promoterPledgedPct' }],
]);
