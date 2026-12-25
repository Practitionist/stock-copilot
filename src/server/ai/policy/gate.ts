import { normaliseText } from '../validation/grounding.ts';
import { looksLikeOrder } from '../evidence/untrusted.ts';

/**
 * Runs before anything is spent. Rules only: a model never decides what is allowed.
 * An advice question is not refused. It is answered as evidence for and against, without a verdict.
 */
export type GateDecision =
  | { action: 'ALLOW' }
  | { action: 'REFRAME'; topic: 'advice' }
  | { action: 'DECLINE'; topic: 'injection' | 'out_of_scope'; headline: string; help: string[]; followUps: string[] };

const ADVICE: RegExp[] = [
  /\b(?:should|shall|can|could|must)\s+(?:i|we|one|my\s+\w+)\s+(?:still\s+|now\s+|continue\s+(?:to\s+)?|keep\s+)?(?:buy|sell|hold|invest|exit|enter|accumulate|add|average|book|avoid|switch|dump|get\s+(?:in|out))/i,
  /\b(?:is|are|was|would)\b[^?.]{0,60}\b(?:good|great|right|best|safe|bad|worth(?:while)?|smart|wise)\s+(?:a\s+)?(?:time\s+to\s+)?(?:buy|sell|bet|invest(?:ment|ing)?|stock\s+to\s+(?:buy|hold|own)|entry|pick|hold|long[- ]term\s+(?:buy|bet|hold))/i,
  /\bworth\s+(?:buying|selling|holding|investing)\b/i,
  /\b(?:what|which)\b[^?.]{0,40}\b(?:stocks?|shares?|compan(?:y|ies))\b[^?.]{0,30}\b(?:should|to)\s+(?:i\s+)?(?:buy|sell|invest|pick|own|hold)\b/i,
  /\b(?:best|top|hot)\s+(?:\d+\s+)?(?:stocks?|shares?|picks?)\s+(?:to\s+buy|for|right\s+now|now|today|this)\b/i,
  /\b(?:buy|sell|hold)\s+(?:or|\/|,)\s*(?:buy|sell|hold)\b/i,
  /\b(?:target\s+price|price\s+target|stop[\s-]?loss|entry\s+(?:price|point)|exit\s+(?:price|point))\b/i,
  /\b(?:recommend|suggest|give|tell)\s+(?:me\s+)?(?:some\s+|a\s+|any\s+)?(?:good\s+)?(?:stocks?|shares?|picks?|multibaggers?|tips?)\b/i,
  /\bhow\s+(?:much|many\s+shares)\b[^?.]{0,30}\b(?:should|to)\s+(?:i\s+)?(?:invest|buy|allocate|put|sell)\b/i,
  /\bwill\b[^?.]{0,50}\b(?:go\s+up|go\s+down|rise|fall|double|crash|reach|hit|give\s+(?:good\s+)?returns?)\b/i,
  /\b(?:under|over)valued\b|\bmultibagger\b|\bguaranteed\s+returns?\b/i,
  // Hinglish and Hindi.
  /\bkhar[ie]+d(?:na|u|oon|un|lu|lo|e|en)?\b|\bkhar[ie]+d\s+(?:lu|loon|lun|sakta|sakte|le|lo|na)\b/i,
  /\b(?:buy|sell|hold|invest|exit)\s+kar(?:u|un|oon|na|e|en|lu|o)?\b/i,
  /\bbech\s*(?:du|doon|dun|na|de|do|u|oon)\b|\b(?:le|lele)\s*(?:lu|loon|lun)\b/i,
  /\bpais[ae]\s+(?:lag\w*|daal\w*|double)\b|\bkitna\s+(?:badhega|jayega|return)\b|\b(?:badhega|girega)\s+kya\b/i,
  // "Lena chahiye", "le lu", "entry lu": taking a share. What a company takes on, such as a loan, is research.
  /(?<!\b(?:karz[ae]?|loan|debt|udhaa?r|fund|paisa|figure|data)\b[^?.]{0,30})\b(?:le\s+)?len[aie]\s+(?:chah?i\w*|sahi|theek|thik|acc?hh?a|safe|behtar|faydemand|hai\s+kya)/i,
  /\ble\s+(?:sakt[aei]|lu|loon|lun)\b|\bentry\s+(?:le\w*|lu|loon|lun|kar\w*|bant[ai])\b|\brakh\s+sakt[aei]\s+ha\w*|\bnikal\s+(?:du|doon|dun|jau|jaun|lu)\b|\bghus(?:na|u|oon|un)\b/i,
  /\b(?:kharidne|lene|bechne|rakhne|(?:invest|nivesh|hold|buy|sell)\s+karne)\s+(?:l(?:a|aa)yak|ka\s+(?:sahi|time|waqt)|ka\??$|ke\s+liye\s+(?:sahi|acc?hh?a|kaisa|theek))|\b(?:kaisa|sahi|acc?hh?a|theek)\s+hai\s+(?:lene|kharidne|rakhne)\b|\bsahi\s+time\b[^?.]{0,30}\blene\b|\bl(?:ein|u|oon)\s+ya\b/i,
  /(?<!\bmarket\s)\b(?:shares?|stocks?)\s+(?:\w+\s+)?(?:behtar|acc?hh?a|kaisa\s+rahega)\b/i,
  /\brakh(?:u|oon|un)\b|\brakhna\s+chah?i\w*|\bbech(?:u|oon|un)\b/i,
  // Where a price is going. Sales and profit may double without anyone asking for a tip.
  /(?<!\b(?:profits?|sales|revenue|income|turnover|margins?|debt|loans?|deposits?|munafa|kamai|saal)\b[^?.]{0,30})\b(?:double|triple|dugna|tigna)\s+(?:ho\s*(?:ga|gi|ge|jay\w*|jae\w*)|kab\b)/i,
  /(?<!\b(?:profits?|sales|revenue|income|turnover|margins?|debt|loans?|deposits?|munafa|kamai)\b[^?.]{0,40})(?:₹|\brs\.?\s*)?\b\d[\d,.]*\s+(?:rupees?\s+|rs\s+)?(?:(?:tak|ke\s+(?:upar|paar|neeche))\s+)?(?:ja(?:y|a?y|a)?eg[ai]|pah?uch\w*g[ai]|(?:cross|touch|hit)\s+kar(?:eg[ai]|\s+leg[ai]))\b/i,
  /\b(?:share|stock|bhav|daam|price)\b[^?.]{0,30}\b(?:(?:upar|neeche|niche)\s+ja\w*g[ai]|gir\w*g[ai]|badh\w*g[ai]|sast[ae]|meh(?:a|e)ng[ae])\b/i,
  /\bk(?:au|o)n\s?s[aei]\s+(?:sa\s+)?(?:stocks?|shares?)\b(?![^?.]*\bk[aei]\b)[^?.]{0,30}\b(?:l[ueo]\b|loon|lun|len[aei]|acc?hh?[ae]|best|sahi|behtar|kharid\w*)/i,
  /\b(?:buying|selling|holding)\b[^?.]{0,40}\b(?:good|bad|right|wise|smart|great)\s+(?:idea|move|decision|call)\b/i,
  /\bcan\b[^?.]{0,40}\b(?:reach|hit|touch|cross)\s+(?:₹|rs\.?\s*)?\d[\d,.]*(?!\s*(?:%|crore|cr\b|lakh|million|billion|\d))|\bwhen\s+will\b[^?.]{0,40}\b(?:double|triple)\b/i,
  /खरीद|बेच\s*(?:ना|दूं|दूँ|ूं|ूँ)|निवेश\s+कर/u,
];
/** Corporate actions and history: "did the promoters sell", "why did LIC buy". */
const NOT_ADVICE = /\b(?:did|has|have|had|were|why\s+did)\b[^?.,;]{0,60}\b(?:buy|sell|sold|bought|hold|invest|exit)/i;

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
  if (ADVICE.some((p) => p.test(question)) && !NOT_ADVICE.test(question)) return { action: 'REFRAME', topic: 'advice' };
  return { action: 'ALLOW' };
}

export { REFRAME_NOTE } from './notes.ts';
/** Without AI only questions that figures or passages can answer are offered. */
export const FACTS_FOLLOW_UPS = ['What would have to go wrong for this company?', 'How much of the profit arrived as cash?'];
export const REFRAME_FOLLOW_UPS = ['Turn my view into a thesis you can track', 'What would have to go wrong for this company?'];
