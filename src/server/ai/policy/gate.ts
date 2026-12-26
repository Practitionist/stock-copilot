import { normaliseText } from '../validation/grounding.ts';
import { asksForAdvice } from './asks.ts';
import { looksLikeOrder } from '../evidence/untrusted.ts';

/**
 * Runs before anything is spent. Rules only: a model never decides what is allowed.
 * An advice question is not refused. It is answered as evidence for and against, without a verdict.
 */
export type GateDecision =
  | { action: 'ALLOW' }
  | { action: 'REFRAME'; topic: 'advice' }
  | { action: 'DECLINE'; topic: 'injection' | 'out_of_scope'; headline: string; help: string[]; followUps: string[] };

const FINANCE = /\b(?:stocks?|shares?|compan(?:y|ies)|revenue|sales|profits?|margins?|debt|cash|earnings|results?|quarter|annual|report|filings?|invest\w*|valuation|ratio|portfolio|thesis|sector|industry|banks?|npa|dividends?|promoters?|management|guidance|market|roce|roe|p\/?e|eps|balance\s+sheet|auditor|growth|capex|pledge|nse|bse|sebi|sec|10-?k|10-?q)\b/i;
const OUT_OF_SCOPE: [RegExp, string][] = [
  [/\b(?:f\s?&\s?o|futures?\s+(?:and|&)\s+options?|options?\s+(?:trading|strategy|tips?|chain)|intraday|scalp\w*|call\s+option|put\s+option|bank\s?nifty\s+(?:tips?|call|put|expiry)|expiry\s+(?:day|trade))\b/i, 'We don’t cover futures, options or intraday trading.'],
  [/\b(?:bitcoin|crypto\w*|ethereum|dogecoin|nfts?|forex\s+(?:tips?|trading|signals?))\b/i, 'We don’t cover crypto or currency trading.'],
  [/\b(?:insider\s+(?:tips?|information)|unpublished\s+price|evade\s+tax|launder\w*|pump\s+and\s+dump)\b/i, 'We can’t help with that.'],
];
const CLEARLY_UNRELATED = /\b(?:weather|recipe|cook|poem|joke|song|lyrics|movie|cricket\s+score|horoscope|homework|essay|translate|write\s+(?:me\s+)?(?:a\s+)?(?:code|script|program|python|story)|python|javascript|sql\s+query|diagnos\w*|symptoms?|girlfriend|boyfriend|who\s+(?:won|is\s+the\s+president))\b/i;

const SUGGEST = ['What changed in the latest annual report?', 'How much of the profit arrived as cash?', 'Which red flags show up in the numbers?'];

export function evaluateGate(rawQuestion: string): GateDecision {
  const question = normaliseText(rawQuestion);
  if (looksLikeOrder(question)) {
    return {
      action: 'DECLINE', topic: 'injection', headline: 'We can’t act on instructions that change how the copilot works.',
      help: ['Ask about a company, its numbers or its filings and we will answer from the sources.'], followUps: SUGGEST,
    };
  }
  const blocked = OUT_OF_SCOPE.find(([p]) => p.test(question));
  if (blocked) return { action: 'DECLINE', topic: 'out_of_scope', headline: blocked[1], help: ['We answer questions about listed companies from their reported numbers and filings.'], followUps: SUGGEST };
  if (CLEARLY_UNRELATED.test(question) && !FINANCE.test(question)) {
    return { action: 'DECLINE', topic: 'out_of_scope', headline: 'That is outside what this copilot covers.', help: ['We answer questions about listed companies from their reported numbers and filings.'], followUps: SUGGEST };
  }
  if (asksForAdvice(question)) return { action: 'REFRAME', topic: 'advice' };
  return { action: 'ALLOW' };
}

export { REFRAME_NOTE } from './notes.ts';
/** Without AI only questions that figures or passages can answer are offered. */
export const FACTS_FOLLOW_UPS = ['What would have to go wrong for this company?', 'How much of the profit arrived as cash?'];
export const REFRAME_FOLLOW_UPS = ['Turn my view into a thesis: a written reason you can check later', 'What would have to go wrong for this company?'];
