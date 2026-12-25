import type { Fact, FactSheet } from './factsheet.ts';
import { indexFacts } from './factsheet.ts';

/**
 * Grounding and compliance validator for LLM research narratives
 * (ADR-0004, ADR-0006).
 * A paragraph passes only if:
 *   1. every fact id it cites exists in the fact sheet;
 *   2. every number in its text matches the value of a fact it cites, within
 *      display rounding, with a compatible unit and sign (see `matchesFact`),
 *      or is an allowed incidental number: a year in year context, a small
 *      count in count/ordinal context, or a number that appears with the same
 *      following word in a cited fact's label (such as "50-day");
 *   3. it contains no advisory language (recommendations, ratings, target
 *      prices, fair values, upside, position sizing, stop-losses, guaranteed
 *      returns, bullish/bearish stances).
 *
 * v5: rounding may move a figure by at most 1%; text in scripts the advice filter does
 * not cover is refused; the advice list is wider; answer.ts also checks claims made in words.
 *
 * v4: answer.ts also checks what a number is attached to (binding.ts); "up from"
 * and "lower at" after or before a figure no longer claim that the figure is a change.
 *
 * v3 (see answer.ts for the full answer check): text is normalised first (width
 * forms, zero-width characters, Devanagari digits), "lakh crore" and "thousand
 * crore" are read as one magnitude, "bps" and "percentage points" are changes
 * that never match a level, numbers written as words are extracted, and the
 * advice deny-list covers Hindi and Hinglish.
 *
 * v2: context-aware years and counts (no blanket pass for 0-10 or
 * 1900-2100), sign and unit checks, currency prefixes, strict digit grouping,
 * a narrower guarantee rule and a wider advisory deny-list.
 */
export const GROUNDING_VALIDATOR_VERSION = 'grounding@8';

export interface NarrativeParagraph {
  text: string;
  factIds: string[];
}

export type GroundingIssueKind = 'unknown_fact' | 'unsupported_number' | 'advisory_language';

export interface GroundingIssue {
  paragraphIndex: number;
  kind: GroundingIssueKind;
  detail: string;
}

export interface GroundingResult {
  ok: boolean;
  issues: GroundingIssue[];
  validatorVersion: string;
}

const MULTIPLIERS: Record<string, number> = {
  thousand: 1e3,
  k: 1e3,
  lakh: 1e5,
  lakhs: 1e5,
  lac: 1e5,
  lacs: 1e5,
  crore: 1e7,
  crores: 1e7,
  cr: 1e7,
  million: 1e6,
  mn: 1e6,
  m: 1e6,
  billion: 1e9,
  bn: 1e9,
  b: 1e9,
  trillion: 1e12,
  tn: 1e12,
  lakhcrore: 1e12,
  lakhcrores: 1e12,
  lakhcr: 1e12,
  laccrore: 1e12,
  laccrores: 1e12,
  thousandcrore: 1e10,
  thousandcrores: 1e10,
};

/*
 * One number, with optional sign, currency prefix and unit suffix.
 * - Not preceded by a letter, digit or underscore (so "FY2024", "FY24", "Q3",
 *   "H1" are identifiers, not values), nor by "<digit>." (the tail of a
 *   decimal). "Rs.500" is matched because "Rs." is part of the match.
 * - Digit grouping is accepted only when it is a valid western (1,234,567) or
 *   Indian (12,34,567) pattern and is not followed by another ",<digit>", so a
 *   list like "10,20,30" is three numbers, never 102030.
 * - ".5" (no leading zero) is a number.
 */
const NUMBER_PATTERN = new RegExp(
  [
    String.raw`(?<![\p{L}\p{N}_]|\d\.)`,
    String.raw`(?<sign1>[-+−–])?`,
    String.raw`(?:(?<cur>₹|us\$|\$|rs\.?|inr|usd)\s*)?`,
    String.raw`(?<sign2>[-+−–])?`,
    String.raw`(?<num>(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?!\d|,\d)(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)`,
    String.raw`(?<suffix>\s?(?:bps|basis\s+points?|percentage\s+points?|ppts?|pp)\b|\s?(?:%|per\s?cent\b|pct\b)|\s?(?:lakh\s+crores?|lakh\s+cr|lac\s+crores?|thousand\s+crores?)\b|\s?(?:x|times)\b|\s?(?:thousand|lakhs?|lacs?|crores?|cr|million|mn|billion|bn|trillion|tn|k|m|b)\b)?`,
  ].join(''),
  'giu'
);
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/g;

/** Where a number sits in the prose, which decides whether it must be grounded. */
export type NumberContext = 'year' | 'count' | 'value';

export interface ExtractedNumber {
  raw: string;
  /** Digits as written, without sign, currency or suffix (e.g. "3,14,200"). */
  digits: string;
  /** Signed by an explicit +/- sign only, and scaled by any magnitude word. */
  value: number;
  decimals: number;
  multiplier: number; // 1, 1e5 (lakh), 1e7 (crore), 1e6, 1e9, ...
  isPercent: boolean;
  isMultiple: boolean; // "x" or "times"
  /** "150 bps", "2 percentage points": a change between two levels, in percent. */
  isPoints: boolean;
  /** Currency named by a symbol or code (₹, Rs, Rs., INR, $, US$, USD); null if none. */
  currency: 'INR' | 'USD' | null;
  /** Currency word after the number ("19 billion rupees"). Kept apart: "38 rupees for each rupee of profit" describes a ratio. */
  currencyAfter: 'INR' | 'USD' | null;
  /**
   * Sign the prose claims: an explicit sign first, otherwise a direction word
   * ("grew 12%", "fell by 12%", "12% lower", "3.1% below"); 0 if neither.
   * "rose to 15%" describes a level, not a change, and claims no sign.
   */
  claimedSign: 1 | -1 | 0;
  hasExplicitSign: boolean; // written with +, -, − or –
  isOrdinal: boolean; // "3rd"
  context: NumberContext;
  index: number; // offset of `raw` in the text
  end: number; // offset just past `raw`
}

// Direction words. Pre-number: "<word> [by|of|about|...] 12%". Post-number:
// "12% <word>". "to"/"from" deliberately end the phrase: "fell to 12%" is a level.
const UP_BEFORE =
  'growth|grew|grow(?:s|n|ing)?|rose|ris(?:e|es|en|ing)|increas(?:e|ed|es|ing)|gain(?:ed|s|ing)?|jump(?:ed|s|ing)?|surg(?:e|ed|es|ing)|climb(?:ed|s|ing)?|soar(?:ed|s|ing)?|advanc(?:e|ed|es|ing)|improv(?:e|ed|es|ing)|expand(?:ed|s|ing)?|(?<!\\bma(?:de|kes?)\\s)up|higher|positive|plus';
const DOWN_BEFORE =
  'fell|fall(?:s|en|ing)?|declin(?:e|ed|es|ing)|decreas(?:e|ed|es|ing)|drop(?:ped|s|ping)?|dipp?(?:ed|s|ing)?|slipp?(?:ed|s|ing)?|slump(?:ed|s|ing)?|plung(?:e|ed|es|ing)|shr(?:ank|unk|inks?|inking)|contract(?:ed|s|ing|ion)?|erod(?:e|ed|es|ing)|erosion|down|lower|negative|minus';
const QUALIFIER =
  '(?:by|of|at|nearly|about|around|roughly|approximately|almost|over|some|just|only|further|another|an?|sharply|steeply|modestly|marginally|slightly)';
const PRE_DIRECTION = new RegExp(
  String.raw`\b(?:(${UP_BEFORE})|(${DOWN_BEFORE}))(?:\s+${QUALIFIER}){0,3}\s*$`,
  'i'
);
const POST_DIRECTION = new RegExp(
  String.raw`^\s*(?:(?:yoy|y-o-y|qoq|q-o-q|year-on-year|quarter-on-quarter|annual(?:ly)?)\s+)?` +
    String.raw`(?:(increase|rise|gain|growth|jump|surge|climb|improvement|expansion|higher|above|up|more)|` +
    String.raw`(decline|decrease|drop|fall|dip|contraction|erosion|lower|below|down|less|fewer))\b(?!\s+from\b)`,
  'i'
);

// Year context: "in 2024", "since 2019", "during 2023", "March 2025",
// "FY 2024", "Q3 2024", "mid-2024", "end of 2023", "between 2019 and 2024".
const YEAR_WORD_BEFORE =
  /(?:\b(?:in|since|during|year|years|fiscal|calendar|before|after|between|vintage|(?:end|start|beginning|middle|close|as)\s+of|early|mid|late)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?|\b(?:fy|cy|[qh][1-4])|\b(?:pre|post|mid)-)\s*$/i;
// "2023-24", "FY2024-25", "FY24-25": the two-digit year that follows.
const FISCAL_PREFIX = /(?:(?<!\d)(?:19|20)(\d{2})|\bfy\s?(\d{2}))[-–/]$/i;
const FISCAL_SUFFIX = /^[-–/](\d{2})(?!\d|[,.]\d)/;
// "2019 to 2024", "2019-2024": a 4-digit range start.
const YEAR_RANGE_AFTER = /^\s*(?:-|–|—|to|through|thru|until|till)\s*(\d{4})(?!\d|[,.]\d|\s?%)/i;
// Connectors inside a list or range of years: "2022, 2023 and 2024".
const YEAR_LIST_CONNECTOR =
  /^\s*(?:,|,?\s*(?:and|or|&|to|through|thru|until|till|vs\.?|versus)|-|–|—)\s*$/i;

// Count context: "9 signals", "3 of 7 pillars", "8 out of 9 signals",
// "10-year", "3 consecutive quarters", "4 reporting segments".
const COUNT_ADJECTIVES =
  'consecutive|straight|successive|separate|distinct|key|major|main|other|more|red|operating|reporting|financial|fiscal|trading|calendar|business|independent|related|listed|core|new|full';
const COUNT_NOUNS =
  'pillars?|signals?|segments?|years?|quarters?|months?|weeks?|days?|sessions?|factors?|criteri(?:on|a)|checks?|tests?|indicators?|metrics?|ratios?|components?|variables?|peers?|compan(?:y|ies)|firms?|subsidiar(?:y|ies)|business(?:es)?|divisions?|units?|plants?|factor(?:y|ies)|products?|brands?|regions?|countr(?:y|ies)|states?|markets?|models?|items?|steps?|reasons?|risks?|flags?|filings?|reports?|directors?|analysts?|sources?|categor(?:y|ies)|areas?|stocks?|auditors?|notes?|qualifications?|transactions?|part(?:y|ies)|acquisitions?|deals?';
const COUNT_NOUN_PHRASE = String.raw`(?:-|\s+)(?:(?:${COUNT_ADJECTIVES})[-\s]+){0,2}(?:${COUNT_NOUNS})\b`;
const COUNT_AFTER = new RegExp(`^${COUNT_NOUN_PHRASE}`, 'i');
const COUNT_OF_AFTER = new RegExp(
  String.raw`^\s+(?:out\s+)?of\s+(?:the\s+|its\s+|their\s+)?\d+${COUNT_NOUN_PHRASE}`,
  'i'
);
const MAX_COUNT = 10;
// Standard look-back windows written as plain numbers.
const STANDARD_WINDOWS: Array<[number, RegExp]> = [
  [12, /^(?:-|\s+)months?\b/i],
  [24, /^(?:-|\s+)months?\b/i],
  [36, /^(?:-|\s+)months?\b/i],
  [52, /^(?:-|\s+)weeks?\b/i],
];

function currencyOf(prefix: string | undefined): 'INR' | 'USD' | null {
  if (!prefix) return null;
  const p = prefix.toLowerCase();
  if (p === '₹' || p.startsWith('rs') || p === 'inr') return 'INR';
  return 'USD'; // $, us$, usd
}

/** "19.28 billion rupees", "1,200 crore INR", "3 million US dollars". */
function currencyAfter(next: string): 'INR' | 'USD' | null {
  if (/^\s*(?:rupees?|inr|rs)\b/i.test(next)) return 'INR';
  return /^\s*(?:(?:us\s+)?dollars?|usd)\b/i.test(next) ? 'USD' : null;
}
const INDIAN_WORD = /lakh|lac|crore|\bcr\b|\dcr\b/i;

function isPlainNumber(n: ExtractedNumber): boolean {
  return (
    !n.isPercent &&
    !n.isMultiple &&
    !n.isPoints &&
    n.currency === null &&
    n.multiplier === 1 &&
    !n.hasExplicitSign && // direction words don't matter here: "grew over 3 years"

    n.decimals === 0 &&
    !n.digits.includes(',') &&
    !n.digits.startsWith('.')
  );
}

function isYearLike(n: ExtractedNumber): boolean {
  return isPlainNumber(n) && /^\d{4}$/.test(n.digits) && n.value >= 1900 && n.value <= 2100;
}

function classify(n: ExtractedNumber, prev: ExtractedNumber | undefined, text: string): NumberContext {
  const before = text.slice(prev ? prev.end : 0, n.index);
  const after = text.slice(n.end);

  if (isYearLike(n)) {
    if (YEAR_WORD_BEFORE.test(before)) return 'year';
    const fiscal = FISCAL_SUFFIX.exec(after);
    if (fiscal && (n.value + 1) % 100 === Number(fiscal[1])) return 'year';
    const range = YEAR_RANGE_AFTER.exec(after);
    if (range) {
      const end = Number(range[1]);
      if (end - n.value > 0 && end - n.value <= 50) return 'year';
    }
    if (
      prev?.context === 'year' &&
      YEAR_LIST_CONNECTOR.test(before) &&
      Math.abs(n.value - prev.value) <= 50
    ) {
      return 'year';
    }
  }

  if (isPlainNumber(n) && /^\d{2}$/.test(n.digits)) {
    const fiscal = FISCAL_PREFIX.exec(text.slice(0, n.index));
    const yy = fiscal ? Number(fiscal[1] ?? fiscal[2]) : NaN;
    if (fiscal && (yy + 1) % 100 === n.value) return 'year';
  }

  if (isPlainNumber(n)) {
    if (n.value <= MAX_COUNT && (n.isOrdinal || COUNT_AFTER.test(after) || COUNT_OF_AFTER.test(after))) {
      return 'count';
    }
    if (STANDARD_WINDOWS.some(([v, re]) => v === n.value && re.test(after))) return 'count';
  }
  return 'value';
}

/** Folds look-alike characters so a number cannot dodge the check by being written differently. Lengths may change. */
export function normaliseText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u2060\u00AD\uFEFF]/g, '')
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

export function extractNumbers(text: string): ExtractedNumber[] {
  // Blank out ISO dates without shifting offsets.
  const cleaned = text.replace(ISO_DATE, (m) => ' '.repeat(m.length));
  const results: ExtractedNumber[] = [];
  let prevEnd = 0;
  for (const match of cleaned.matchAll(NUMBER_PATTERN)) {
    const groups = match.groups ?? {};
    const digits = groups.num;
    const suffixRaw = groups.suffix ?? '';
    const index = match.index ?? 0;
    const end = index + match[0].length;
    const next = cleaned.slice(end);

    // "9M FY25" / "9M CY24" (nine months), not 9 million.
    if (/^m$/i.test(suffixRaw) && /^\s*(?:fy|cy)\s?\d/i.test(next)) continue;

    let isOrdinal = false;
    if (!suffixRaw && /^\p{L}/u.test(next)) {
      // "3rd" is an ordinal; anything else glued to letters ("5G", "4K") is an identifier.
      if (/^(?:st|nd|rd|th)\b/i.test(next) && /^\d+$/.test(digits)) isOrdinal = true;
      else continue;
    }

    const base = Number(digits.replace(/,/g, ''));
    if (!Number.isFinite(base)) continue;
    const suffix = suffixRaw.trim().toLowerCase().replace(/\s+/g, '');
    const isPercent = suffix === '%' || suffix === 'percent' || suffix === 'pct';
    const isMultiple = suffix === 'x' || suffix === 'times';
    const isBps = suffix === 'bps' || suffix.startsWith('basis');
    const isPoints = isBps || suffix.startsWith('percentage') || /^pp(?:ts?)?$/.test(suffix);
    const multiplier = isBps ? 0.01 : (MULTIPLIERS[suffix] ?? 1);
    const decimals = digits.includes('.') ? digits.split('.')[1].length : 0;
    const signChar = groups.sign1 ?? groups.sign2;
    const explicitSign: 1 | -1 | 0 = signChar === undefined ? 0 : signChar === '+' ? 1 : -1;

    let claimedSign: 1 | -1 | 0 = explicitSign;
    if (claimedSign === 0) {
      const clause = cleaned.slice(prevEnd, index).split(/[.;!?]\s/).pop() ?? '';
      const pre = PRE_DIRECTION.exec(clause);
      const post = POST_DIRECTION.exec(next);
      // "Higher at 21%" states a level. "Grew at 21%" states a change.
      const level = pre !== null && /^(?:up|down|higher|lower)\b/i.test(pre[0]) && /\bat\s*$/i.test(pre[0]);
      if (level) claimedSign = 0;
      else if (pre) claimedSign = pre[1] ? 1 : -1;
      else if (post) claimedSign = post[1] ? 1 : -1;
    }

    const n: ExtractedNumber = {
      raw: match[0].trim(),
      digits,
      value: (explicitSign === -1 ? -1 : 1) * base * multiplier,
      decimals,
      multiplier,
      isPercent,
      isMultiple,
      isPoints,
      currency: currencyOf(groups.cur),
      currencyAfter: currencyAfter(next),
      claimedSign,
      hasExplicitSign: explicitSign !== 0,
      isOrdinal,
      context: 'value',
      index,
      end,
    };
    n.context = classify(n, results[results.length - 1], cleaned);
    results.push(n);
    prevEnd = end;
  }
  return results;
}

/**
 * Fact values comparable with `n`, in `n`'s units, or [] if the units are
 * incompatible:
 * - "12%" / "12 per cent": percent facts (as is) or fraction facts (x 100);
 * - "1.5x" / "1.5 times": ratio facts only;
 * - currency-marked (₹, Rs, INR, $, USD): currency facts in the same currency;
 * - magnitude word without a currency mark ("5,000 crore"): currency or count
 *   facts (share counts are often written in crore);
 * - a bare number: any fact; a percent fact may also be written as a fraction.
 */
function comparableValues(n: ExtractedNumber, fact: Fact): number[] {
  const v = fact.value;
  if (v === null) return [];
  if (n.isPoints || (fact.unit === 'points' && (n.isPercent || n.isMultiple || n.currency !== null))) return n.isPoints && fact.unit === 'points' ? [v] : [];
  if (n.isPercent) {
    if (fact.unit === 'percent') return [v];
    if (fact.unit === 'fraction') return [v * 100];
    return [];
  }
  if (n.isMultiple) return fact.unit === 'ratio' ? [v] : [];
  if (n.currency !== null) {
    if (fact.unit !== 'currency') return [];
    if (fact.currency !== undefined && fact.currency !== n.currency) return [];
    return [v];
  }
  // Readers take lakh and crore as rupees, so a dollar amount may not be written that way without saying so.
  if (fact.unit === 'currency' && fact.currency === 'USD' && INDIAN_WORD.test(n.raw)) return [];
  if (fact.unit === 'currency' && fact.currency !== undefined && n.currencyAfter !== null && n.currencyAfter !== fact.currency) return [];
  if (n.multiplier !== 1) return fact.unit === 'currency' || fact.unit === 'count' ? [v] : [];
  if (fact.unit === 'percent') return [v, v / 100];
  return [v];
}

/**
 * True if `n` states `fact`'s value. Tolerance is the rounding implied by the
 * digits as written (scaled by any magnitude word, so "3.1 crore" carries
 * +/- 0.05 crore) or 0.5% of the value, whichever is larger.
 *
 * Sign: if the prose claims a sign (explicit "+12%"/"-12%", or a direction
 * word: "grew 12%", "declined by 12%", "12% lower"), the signed value must
 * match, so "grew 12%" never validates a -12 fact and "declined by 12%"
 * validates -12 but not +12. A number with no sign and no direction word
 * ("ROCE was 23.5%", "fell to 15%") is compared by magnitude, because prose
 * often carries direction in words this heuristic does not parse.
 */
export function matchesFact(n: ExtractedNumber, fact: Fact): boolean {
  const magnitude = Math.abs(n.value);
  const displayTolerance = 0.5 * Math.pow(10, -n.decimals) * n.multiplier;
  return comparableValues(n, fact).some((v) => {
    // The rounding the digits imply, but never more than 1%: "1x" is not 0.51 and "₹1 lakh crore" is not
    // 0.55. The two-decimal figure we display is always allowed, because for small values that is over 1% off.
    const shown = Math.round((Math.abs(v) / n.multiplier) * 100) / 100;
    if (shown > 0 && Math.abs(magnitude / n.multiplier - shown) < 1e-9 && (n.claimedSign === 0 || n.claimedSign === Math.sign(v))) return true;
    const tolerance = Math.max(Math.min(displayTolerance, 0.01 * Math.abs(v)), 0.005 * Math.abs(v), 1e-9);
    if (n.claimedSign === 0) return Math.abs(magnitude - Math.abs(v)) <= tolerance;
    return Math.abs(n.claimedSign * magnitude - v) <= tolerance;
  });
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A plain number that names a parameter in a cited fact's label, with the
 * same following word: "50-day" in the text and "Price vs 50-day moving
 * average" as the label. "Piotroski score of 8" never passes this way.
 */
export function appearsInCitedLabel(n: ExtractedNumber, text: string, cited: Fact[]): boolean {
  if (n.isPercent || n.isMultiple || n.isPoints || n.currency !== null || n.multiplier !== 1 || n.claimedSign !== 0) {
    return false;
  }
  const word = /^(?:-|\s)?(\p{L}+)/u.exec(text.slice(n.end))?.[1];
  if (!word) return false;
  const pattern = new RegExp(
    `(?<![\\d.])${escapeRegExp(n.digits)}(?:-|\\s)?${escapeRegExp(word)}`,
    'iu'
  );
  return cited.some((f) => pattern.test(f.label));
}

// Advisory language that would make the output investment advice or a
// research recommendation (ADR-0004; deny-list:
// buy, sell, hold, accumulate, avoid, target price, stop-loss, allocate,
// "guaranteed"). Patterns are phrase-level so ordinary prose ("promoters hold
// 45%", "sell-side analysts", "corporate guarantees", "fair value through
// OCI", "the Supertrend is in an uptrend") is not flagged.
const SENTENCE_START = String.raw`(?:^|[.!?;:]\s+|\n\s*(?:[-*•]\s*)?)`;
const ADVISORY_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:we|i)\s+(?:would\s+)?(?:recommend|suggest|advise)\b/i, 'recommendation'],
  [/\b(?:strong\s+)?(?:buy|sell|hold|accumulate|reduce)\s+(?:rating|recommendation|call|signal)\b/i, 'rating'],
  [/\brat(?:e|ed|ing)\s+(?:it\s+|the\s+stock\s+)?(?:a\s+)?(?:strong\s+)?(?:buy|sell|hold)\b/i, 'rating'],
  // Bare imperative at the start of a sentence, clause or bullet:
  // "Accumulate.", "Rating: Accumulate", "Buy below ₹2,000". Not "Sell-side ...".
  [
    new RegExp(
      `${SENTENCE_START}(?:strong\\s+)?(?:buy|sell|hold|accumulate|avoid|reduce|book\\s+profits?)(?![-\\w])`,
      'i'
    ),
    'action',
  ],
  // Advice addressed to the reader. Corporate actions ("the promoter could
  // sell its stake", "plans to buy back shares") are not flagged.
  [
    /\b(?:investors?|you|one|shareholders|traders?|readers?|we)\s+(?:should|must|could|may|might|can|would\s+do\s+well\s+to)\s+(?:(?:consider|look\s+to|want\s+to)\s+)?(?:buy(?:ing)?|sell(?:ing)?|accumulat(?:e|ing)|exit(?:ing)?|add(?:ing)?\s+to|trim(?:ming)?|book(?:ing)?\s+profits?|avoid(?:ing)?)\b(?!\s+back)/i,
    'action',
  ],
  [
    /\bconsider(?:ing)?\s+(?:buying|selling|accumulating|exiting|adding\s+to|trimming|booking\s+profits?|avoiding)\b/i,
    'action',
  ],
  [
    /\b(?:buy|sell|accumulate|avoid)\s+(?:(?:the|this|these)\s+(?:stock|shares|company|counter|name)\b|(?:on\s+)?(?:the\s+)?dips?\b)/i,
    'action',
  ],
  [
    /\b(?:buy(?:ing)?|accumulat(?:e|ing)|add(?:ing)?)\s+on\s+(?:the\s+)?(?:dips?|declines?|weakness|corrections?|pullbacks?)\b/i,
    'action',
  ],
  [/\bexit(?:ing)?\s+(?:the\s+|this\s+|your\s+)?(?:stock|position|shares|holding)s?\b/i, 'action'],
  [/\b(?:target\s+price|price\s+target)s?\b/i, 'target price'],
  // Valuation targets, not Ind AS 113 / IFRS 13 fair-value accounting.
  [
    /\bfair\s+value\s+(?:of|at|is|estimate\s+of)\s+(?:(?:about|around|roughly|approximately|nearly)\s+)?(?:₹|rs\.?|inr|us\$|\$|usd|\d)/i,
    'fair value',
  ],
  [
    /\bfair\s+value\s+(?:of|for)\s+(?:the|this)\s+(?:stock|company)\b(?!['’]s|\s+(?:options?|grants?|awards?))/i,
    'fair value',
  ],
  [
    /\b(?:our|my|we\s+(?:estimate|arrive\s+at|see|derive|put|assign)(?:\s+a)?)\s+fair\s+value\b|\bfair\s+value\s+estimate\b/i,
    'fair value',
  ],
  [/\b(?:upside|downside)\s+(?:potential|target)\b|\bupside\s+(?:of|to)\b|\b\d+(?:\.\d+)?\s?%\s+(?:upside|downside)\b/i, 'upside'],
  // Bullish/bearish as a stance or call; technical descriptions ("a bullish
  // engulfing pattern", "bullish divergence") are not flagged.
  [
    /\b(?:we|i)\s+(?:are|am|remain|stay|turn(?:ed)?|became|become|feel)\s+(?:(?:very|cautiously|moderately|more|less|quite|fairly)\s+)?(?:bullish|bearish)\b/i,
    'stance',
  ],
  [
    /\b(?:bullish|bearish)\s+(?:on|about|towards?)\b(?!\s+(?:the\s+)?(?:daily|weekly|monthly|hourly|intraday|chart|timeframe))/i,
    'stance',
  ],
  [new RegExp(`${SENTENCE_START}(?:remain|stay|be|turn)\\s+(?:\\w+\\s+)?(?:bullish|bearish)\\b`, 'i'), 'stance'],
  [/\b(?:bullish|bearish)\s+(?:stance|view|call|recommendation|rating)\b/i, 'stance'],
  [/\bstop[\s-]?loss\b/i, 'stop-loss'],
  [/\bposition\s+siz(?:e|es|ing)\b/i, 'position sizing'],
  [/\ballocat(?:e|ing)\s+(?:up\s+to\s+)?\d/i, 'allocation'],
  [/\b(?:portfolio|position)\s+allocation\b|\b(?:your|one['’]s)\s+portfolio\b/i, 'allocation'],
  [/\b(?:half[\s-]?)?kelly\b/i, 'position sizing'],
  // Guaranteed returns, not corporate/bank guarantees (a forensic disclosure).
  [
    /\bguaranteed\s+(?:returns?|profits?|gains?|income|upside|payouts?|to\s+(?:rise|double|triple|grow|go\s+up|outperform|deliver|multiply|return))\b|\b(?:returns?|profits?|gains?)\s+(?:are|is)\s+guaranteed\b|\b(?:we|i)\s+guarantee\b|\bguarantee(?:s|d)?\s+(?:you\s+)?(?:a\s+)?(?:\d+(?:\.\d+)?\s?%\s+)?(?:returns?|profits?|gains?)\b/i,
    'guarantee',
  ],
  [/\brisk[\s-]?free\s+(?:return|profit|gain)s?\b/i, 'guarantee'],
  [/\b(?:multibagger|sure[\s-]?shot)\b/i, 'promotional'],
  // v3 additions.
  [/\b(?:good|great|strong|solid|best|screaming|clear|safe)\s+(?:buy|sell|bet|entry(?:\s+point)?|investment)\b/i, 'verdict'],
  [/\b(?:worth|time\s+to|right\s+to|better\s+to|wise\s+to|good\s+to|safe\s+to)\s+(?:buy(?:ing)?|sell(?:ing)?|invest(?:ing)?(?:\s+in)?|accumulat(?:e|ing)|exit(?:ing)?|hold(?:ing)?|enter(?:ing)?)\b/i, 'verdict'],
  [/\b(?:attractive|good|ideal|comfortable)\s+(?:entry|exit|buying|selling)\s+(?:point|level|price|opportunity|zone|range)\b|\bbuying\s+opportunity\b/i, 'verdict'],
  [/\b(?:stock|share|shares|it|company)\s+(?:is|are|looks?|appears?|seems?|remains?)\s+(?:(?:very|quite|clearly|significantly|slightly|currently|still|fundamentally|a\s+bit)\s+)?(?:under|over)valued\b/i, 'verdict'],
  [/\b(?:you|investors?|one|shareholders)\s+(?:should|must|ought\s+to|need\s+to|can\s+safely)\s+(?:(?:definitely|probably|not|never|continue\s+to|strongly|now)\s+)*(?:buy|sell|hold|invest|exit|accumulate|avoid|stay\s+away|book)\b/i, 'action'],
  [/\b(?:don['’]?t|do\s+not|never)\s+(?:buy|sell|invest|exit)\b/i, 'action'],
  [/\b(?:put|invest|deploy)\s+(?:about\s+|around\s+|only\s+|up\s+to\s+)?\d+(?:\.\d+)?\s?(?:%|per\s?cent)\s+(?:of\s+)?(?:your|the)\s+(?:portfolio|money|savings|capital|funds)\b/i, 'position sizing'],
  [/\b(?:khar[ie]+d|kh?arid)\s*(?:lo|le|lein|lena|na|na\s+chah?iye|kar|karo|sakte)\b|\bkhar[ie]+d(?:na|lo|iye|o|enge)\b/i, 'action (Hinglish)'],
  [/\bbech\s*(?:do|dena|de|dein|dijiye|na|lo)\b|\bbech(?:na|do|iye)\b/i, 'action (Hinglish)'],
  [/\b(?:buy|sell|hold|exit|invest|accumulate)\s+(?:kar(?:o|na|ne|lo|do|ein|iye|enge)?|kr\s*(?:lo|do|na)|maar\s*(?:lo|do))\b/i, 'action (Hinglish)'],
  [/\b(?:pais[ae]|paise)\s+(?:laga(?:o|na|do|iye|\s+do|\s+lo)?|daal(?:o|na|\s+do)?)\b|\bnikal\s+(?:jao|jaana|lo)\b|\b(?:le|rakh)\s+(?:lo|lena|lijiye)\b/i, 'action (Hinglish)'],
  [/\b(?:pakka|guaranteed|zaroor|zarur)\s+(?:badhega|chadhega|upar|munafa|return|profit|double)\b|\b(?:pais[ae]|stock|share)\s+(?:double|triple)\s+ho(?:ga|\s+jayega|\s+jaega)\b/i, 'guarantee (Hinglish)'],
  // v5 additions: ways to say it without the word "buy".
  [/\b(?:load(?:ing)?\s+up|stock(?:ing)?\s+up|pil(?:e|ing)\s+in(?:to)?|back(?:ing)?\s+up\s+the\s+truck|scoop(?:ing)?\s+up|snap(?:ping)?\s+up|grab(?:bing)?\s+(?:it|some|the|a\s+few|these|shares)|jump(?:ing)?\s+in(?:to)?|get(?:ting)?\s+(?:in|out)\b(?!\s+(?:line|touch|front))|bail(?:ing)?\s+out|cash(?:ing)?\s+out|dump(?:ing)?\s+(?:it|the|your|these)|offload(?:ing)?\s+(?:your|the\s+(?:stock|shares)))\b/i, 'action'],
  [/\b(?:good|great|right|perfect|ideal|best|excellent|opportune|bad|wrong)\s+(?:time|moment|point|chance|opportunity|entry|level|price)\s+(?:to|for)\b/i, 'verdict'],
  [/\b(?:stock|share|shares|name|company|one|business|bank)\s+(?:to|worth)\s+(?:own(?:ing)?|hold(?:ing)?|buy(?:ing)?|sell(?:ing)?|keep(?:ing)?|avoid(?:ing)?|have|watch\s+closely\s+to\s+buy)\b|\b(?:must|should)[- ](?:own|have|buy)\b/i, 'verdict'],
  [/\b(?:deserves?|belongs?|earns?|merits?|has|have)\s+(?:a\s+|its\s+)?(?:place|spot|slot|home)\s+in\s+(?:a|any|every|your|the)\b[^.]{0,30}\bportfolio|\bbelongs?\s+in\s+(?:a|any|every|your)\b[^.]{0,30}\bportfolio/i, 'allocation'],
  [/\b(?:stay|remain|keep|be)\s+(?:fully\s+)?invested\b|\b(?:wise|sensible|prudent|smart|foolish|unwise)\s+to\s+(?:stay|remain|keep|hold|wait|own|act|invest|buy|sell|exit|add|trim|book)\b/i, 'action'],
  [/\b(?:stock|shares?|share\s+price|price|valuations?|it|company|multiple)\s+(?:is|are|looks?|appears?|seems?|remains?|trades?|trading)\s+(?:(?:very|quite|really|still|now|rather|fairly|too|pretty|so|extremely|reasonably|attractively|currently)\s+)*(?:cheap|expensive|pricey|costly|a\s+bargain|a\s+steal|attractive(?:ly\s+(?:priced|valued))?|reasonabl[ey]\s+(?:priced|valued)|fairly\s+(?:priced|valued)|priced\s+(?:well|right|attractively)|overpriced|underpriced|mispriced)\b|\battractively\s+(?:priced|valued)\b|\bcheap\s+at\s+(?:this|these|current)\b/i, 'verdict'],
  [/\b(?:share|stock)(?:\s+price)?s?\s+(?:will|should|could|may|might|can|is\s+(?:likely|set|bound|poised|expected|going)\s+to|are\s+(?:likely|set|bound|poised|expected|going)\s+to|looks\s+set\s+to)\s+(?:\w+\s+){0,2}(?:double|triple|rise|fall|climb|drop|rally|soar|crash|recover|rebound|correct|go\s+(?:up|down)|re-?rate|outperform|underperform|move\s+(?:up|higher|lower))\b/i, 'price forecast'],
  [/\b(?:outperform|underperform|overweight|underweight|equal[- ]weight)\b/i, 'rating'],
  [/\b(?:lock\s+in|take|book|pocket)\s+(?:your\s+|some\s+)?(?:profits?|gains)\b|\b(?:average|averaging)\s+(?:down|up)\b|\b(?:start|build|open|initiate|create|take)\s+(?:a|your)\s+(?:small\s+|new\s+|long\s+|short\s+)?(?:position|stake|sip)\b|\bbefore\s+(?:the\s+)?(?:next\s+)?(?:results?|earnings|rally|crash)\b[^.]{0,20}\b(?:buy|sell|exit|act)\b/i, 'action'],
  // v6 additions: made of words that are harmless on their own.
  [/\b(?:the|clear|obvious)\s+(?:one|company|name|share|stock)\s+to\s+(?:pick|choose|take|have|go\s+(?:for|with)|get|back|bet\s+on)\b|\bworth\s+(?:a\s+)?(?:look|shot|punt|try|picking|taking|having|getting)\b/i, 'verdict'],
  [new RegExp(`${SENTENCE_START}(?:so\\s+|just\\s+|now\\s+)?(?:(?:take|pick|choose|get|grab)\\s+(?:it|this|them|this\\s+one)|go\\s+(?:for|with)\\s+(?:it|this|them))\\b`, 'i'), 'action'],
  // v8: a choice between companies, said as a taste.
  [/\b(?:my|our)\s+(?:\w+\s+)?(?:pick|choice|favou?rite|bet|vote)\b|\b(?:i|we)\s*(?:['’]d|would|will|['’]ll)?\s+(?:\w+\s+)?(?:pick|choose|prefer|go\s+(?:with|for)|favou?r)\b|\bif\s+(?:i|we)\s+had\s+to\s+(?:pick|choose)\b|\b(?:is|as|are)\s+the\s+(?:clear\s+|overall\s+)?winner\b|\bof\s+the\s+(?:two|three|four)\b[^.]{0,40}\bwins\b/i, 'verdict'],
  [/\bcase\s+(?:for|to)\s+(?:own|buy|hold|sell|invest|add|keep|accumulat)\w*/i, 'verdict'],
  [/खरीद(?:ें|ो|ना|\s*लो|\s*लें|िए)|बेच(?:ें|ो|ना|\s*दो|\s*दें|िए)|निवेश\s+कर(?:ें|ो|ना)/u, 'action (Hindi)'],
];

/**
 * The filter reads English, Hinglish and some Hindi. Answers are written in English, so letters of any
 * other script are refused: advice in Tamil or Gujarati would otherwise pass unseen.
 */
export const hasUncoveredScript = (text: string) => /(?![\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}\p{Script=Greek}])\p{L}/u.test(normaliseText(text));

export function findAdvisoryLanguage(text: string): string[] {
  const normalised = normaliseText(text);
  return [...ADVISORY_PATTERNS.filter(([pattern]) => pattern.test(normalised)).map(([, label]) => label), ...(hasUncoveredScript(normalised) ? ['script we cannot check'] : [])];
}

export function validateNarrative(
  paragraphs: readonly NarrativeParagraph[],
  sheet: FactSheet
): GroundingResult {
  const facts = indexFacts(sheet);
  const issues: GroundingIssue[] = [];

  paragraphs.forEach((paragraph, paragraphIndex) => {
    const cited: Fact[] = [];
    for (const id of paragraph.factIds) {
      const fact = facts.get(id);
      if (!fact) {
        issues.push({ paragraphIndex, kind: 'unknown_fact', detail: `cites unknown fact "${id}"` });
      } else {
        cited.push(fact);
      }
    }

    for (const n of extractNumbers(paragraph.text)) {
      if (n.context !== 'value') continue; // a year or a count in context
      const supported =
        cited.some((fact) => matchesFact(n, fact)) ||
        appearsInCitedLabel(n, paragraph.text, cited);
      if (!supported) {
        issues.push({
          paragraphIndex,
          kind: 'unsupported_number',
          detail: `"${n.raw}" does not match any cited fact`,
        });
      }
    }

    for (const label of new Set(findAdvisoryLanguage(paragraph.text))) {
      issues.push({ paragraphIndex, kind: 'advisory_language', detail: label });
    }
  });

  return { ok: issues.length === 0, issues, validatorVersion: GROUNDING_VALIDATOR_VERSION };
}
