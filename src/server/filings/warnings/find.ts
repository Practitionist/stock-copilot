import { WARNING_IDS, WARNINGS_VERSION, type WarningId, type WarningPlace, type WarningQuote, type WarningsIn } from '../../../contracts/warnings.ts';
import { furnitureOf, GONE, unitsOf } from './page.ts';
import { pieces } from '../../ai/evidence/sentences.ts';
import { datesIn } from '../read/recognise.ts';
import { REMOVED_MARK, sanitiseDocument } from '../../ai/evidence/untrusted.ts';

/**
 * Looks through an annual report for the things people check twice. Every hit is a sentence of the report. Most of an
 * auditor's report is standard text that names fraud, doubt and weakness without saying that there is any, so a rule needs
 * words that say it happened, and `STANDARD` takes out the rest. By rules, so nothing written in a report can steer it. Pure.
 */
export interface Part { page: number | null; text: string }
interface Rule { /** Only in the auditor's report, or only outside it. */ in?: 'AUDIT' | 'COMPANY'; find: RegExp; not?: RegExp; /** Has to stand in the same sentence. */ also?: RegExp; /** Takes it out only when it stands before the end of the match. "Fined for not reporting" is still a fine. */ before?: RegExp; /** Takes it out only when it stands close by. */ near?: RegExp; /** Only the name of a table. It counts when figures follow it. */ table?: true; /** Counts without an amount. The figures stand in the table below it. */ bare?: true }

/** Standard text on what an audit is, what words mean and what the rules ask for. */
const STANDARD = /\bwe are required to\b|\bif we conclude\b|\bwhether (?:a |any )?(?:material|due to)\b|\bassessing the risk\b|\brisks? of (?:not detecting|material misstatement)\b|\breasonable assurance\b|\bcould reasonably be expected\b|\bmay (?:occur|become|cause|involve)\b|\bresponsib(?:le|ility|ilities) (?:for|of|include)\b|\bcan arise from\b|\bprevent(?:ing|ion) and detect(?:ing|ion)\b|\bterms of reference\b|\bpursuant to regulation\b.*\bpolicy\b/i;
const MONEY = /\d[\d,]*(?:\.\d+)?\s*(?:crores?|lakhs?|millions?|billions?|mn\b|bn\b)|(?<![\d.])\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|[₹`$]\s?\d/i;
/** "Claims not acknowledged as debts 407.6 415.7": this year and the one before, in a table that gives the unit above. */
const ROW = /\bdebts?\s*[*^#]*\s+\d[\d,.]*\s+(?:\d[\d,.]*|[-–])/i;
const NO = /\b(?:no|not|nor|neither|none|never|nil|without)\b|n['’]t\b/i;

const RULES: Record<WarningId, { found: Rule[]; none: Rule[] }> = {
  opinion: {
    found: [
      { in: 'AUDIT', find: /\bexcept for the (?:possible )?effects? of the matters?\b|\bwe do not express an opinion on the\b|\bdo(?:es)? not give a true and fair view\b|\b(?:our|we have (?:issued|expressed)) an? (?:qualified|adverse) opinion\b/i, not: /internal financial controls/i },
      { find: /\b(?:given|gave|issued|expressed|contains?) (?:a |an )?(?:qualified|adverse) (?:audit )?opinion\b|\b(?:the )?qualified opinion issued\b/i, not: /internal financial controls (?:with|over)/i },
    ],
    none: [{ in: 'AUDIT', find: /\bgives? a true and fair view\b/i, not: /\bnot give\b|\bmanagement\b|\bexcept for\b|\bpreparation\b/i }, { in: 'COMPANY', find: /\b(?:no|any|without)\b.{0,30}\b(?:audit )?(?:qualifications?|reservations?)\b.{0,160}\bauditors?\b|\bauditors?\b.{0,160}\b(?:no|not (?:contain|have) any)\b.{0,20}\bqualifications?\b/i, not: /secretarial/i }],
  },
  emphasis: { found: [{ in: 'AUDIT', find: /\b(?:we|the auditors?) (?:also )?(?:draw|drawn|invite) (?:your )?attention to\b/i }], none: [] },
  'going-concern': {
    found: [{ find: /\bmaterial uncertainty\b.{0,160}\b(?:going concern|significant doubt)\b|\b(?:cast|raise)s? significant doubt\b/i, not: /\bnothing has come\b|\bno material uncertainty\b|\bdoes not exist\b|\bwhether\b|\bmay cast\b.*\bif\b/i }],
    none: [{ in: 'AUDIT', find: /\bnothing has come to our attention\b.{0,120}\bmaterial uncertainty exists\b|\bno material uncertainty\b/i }],
  },
  'key-matters': { found: [{ in: 'AUDIT', find: /\bdetermined the matters? described below\b.{0,80}\bkey audit matters?\b|\bkey audit matters? (?:is a matter|are those matters)\b/i }], none: [] },
  'auditor-change': {
    found: [{ in: 'AUDIT', find: /\bpredecessor\b.{0,40}\bauditors?\b/i }, { find: /\bstatutory auditors?\b.{0,80}\b(?:has|have) resigned\b|\bresignation of (?:the )?(?:joint )?statutory auditors?\b/i, not: /\b(?:no|not|none|nil|if any|in case of|listed entity|if)\b/i }],
    none: [{ find: /\b(?:no|not been any) resignation\b.{0,40}\bauditors?\b/i }],
  },
  controls: {
    found: [{ in: 'AUDIT', find: /\bmaterial weakness(?:es)? (?:has|have|was|were|is|are) (?:been )?(?:identified|reported|noted)\b|\bfollowing material weakness|\bqualified opinion\b.{0,200}\binternal financial controls?\b|\bnot operating effectively\b|\bdid not have an? adequate internal\b/i, not: /\bno material weakness/i }, { in: 'COMPANY', find: /\bqualified opinion\b.{0,120}\binternal financial controls?\b|\bmaterial weakness(?:es)? (?:in|was|were|has|have)\b/i, not: /\b(?:no|not|nor|neither|none|never|nil|without|any)\b/i }],
    none: [{ in: 'AUDIT', find: /\badequate internal financial controls?\b.{0,300}\boperating effectively\b|\bunmodified opinion on the adequacy and operating effectiveness\b/i, not: /\bnot\b|\bdesign, implementation\b/i }],
  },
  dues: {
    found: [{ in: 'AUDIT', find: /\b(?:slight |serious |some )?delays? in (?:a few|depositing|deposit|respect of|remitt\w+|payment)\b/i, not: /\bno (?:slight |serious )?delays?\b|investor education/i }, { in: 'AUDIT', find: /\bundisputed\b.{0,500}\b(?:outstanding|arrears|payable)\b.{0,300}\b(?:except|as follows|as under|given below|as below)\b|\b(?:slight |serious |some )?delays? in (?:a few|depositing|deposit|respect of|remitt\w+|payment)\b|\bnot been (?:generally )?regular(?:ly)?\b.{0,40}\bdeposit/i, not: /\b(?:no|there (?:are|were) no) undisputed\b|\bno (?:delays?|slight)\b|investor education/i }],
    none: [{ in: 'AUDIT', find: /\bno undisputed\b/i }],
  },
  loans: {
    found: [{ in: 'AUDIT', find: /\bhas (?:provided|granted|given|made) (?:\w+ ){0,3}loans?\b.{0,100}\bdetails\b.{0,30}\bgiven below\b/i, not: NO }, { in: 'AUDIT', find: /\b(?:granted|provided|given|made)\b.{0,120}\bloans?\b.{0,300}\b(?:related part(?:y|ies)|subsidiar(?:y|ies)|associates?|joint ventures?)\b|\bloans?\b.{0,200}\brepayable on demand\b/i, not: /\b(?:not|neither|no)\b|\bother than\b|\bdefault/i }],
    none: [{ in: 'AUDIT', find: /\b(?:has|have) (?:not|neither)\b.{0,160}\b(?:granted|provided|given|made)\b.{0,120}\bloans?\b/i, not: /\bdefault|sections? 18[56]|repayable on demand/i }],
  },
  fraud: {
    found: [
      { find: /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s*(?:\([\w ]+\)\s*)?(?:instances?|cases?)\b.{0,50}\bfrauds?\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:\w+ )?fraud cases?\b|\bas (?:a )?fraud (?:against|on|committed)\b|\breported\b.{0,160}\bcentral government\b.{0,80}\b143\s?\(12\)|\b(?:filed|submitted)\b.{0,80}\bADT-4\b|\b(?:some|few|several) (?:instances?|incidents?|cases?) of frauds?\b/i,
        // A piece that starts in the middle may have lost its "no report under sub-section".
        not: /\b(?:no|not|nil)\b|\bexcept number\b|^\(\d+\) of\b|^\p{Ll}.*ADT-4/iu },
      // "Other than the suspected fraud at ..., there were no instances": the sentence says no, and there was one.
      { find: /\b(?:other than|except(?: for)?|apart from|save for)\b.{0,60}\b(?:frauds?|embezzlement|misappropriation)\b(?!.{0,20}\bpolic)/i },
      { in: 'AUDIT', find: /\bfrauds?\b.{0,40}\b(?:by|on|against) the (?:company|bank|holding company)\b.{0,200}\b(?:has|have) been (?:noticed|reported|identified)\b|\bexcept\b.{0,120}\bfrauds?\b/i, not: /\bno\b|\bnot\b/i },
    ],
    none: [{ find: /\b(?:no|nor any) (?:material |significant )?frauds?\b.{0,40}\b(?:by|on|has|have)\b|\bauditors?\b.{0,120}\b(?:not|neither)\b.{0,120}\b(?:report(?:ed|ing)|noted)\b.{0,200}\b(?:frauds?|143\s?\(12\))|\bneither\b.{0,160}\bauditors?\b.{0,80}\b(?:reported|identified)\b.{0,160}\b(?:frauds?|143\s?\(12\))|\bno (?:instances?|cases?|incidents?) of (?:any )?frauds?\b/i,
      // The secretarial auditor alone says nothing about what the auditor of the accounts reported.
      not: /^(?!.*\bstatutory auditors?\b).*\bsecretarial auditors?\b|\b(?:other than|except|apart from)\b/i }],
  },
  defaults: { found: [{ in: 'AUDIT', find: /\b(?:has|have) defaulted\b|\bdefaults? in (?:the )?(?:re)?payment\b/i, not: /\bnot\b|\bno\b|\bwil?lful\b/i }], none: [{ in: 'AUDIT', find: /\b(?:has|have) not defaulted\b/i }] },
  related: {
    found: [{ in: 'COMPANY', find: /\brelated party transactions?\b.{0,200}\barm['’]?s?[- ]length\b.{0,120}\bexcept\b/i }, { in: 'COMPANY', find: /\bnot (?:at|on|on an) arm['’]?s?[- ]length\b|\bmaterial related party transactions?\b.{0,160}\b(?:entered|undertaken|approved)\b/i, not: /\b(?:no|did not|has not|had not|none|nil|if)\b|\bpolicy\b|\bdetails of contracts\b/i }],
    none: [{ in: 'COMPANY', find: /\b(?:no|not (?:entered into )?any) (?:materially significant|material(?:ly)?)\b.{0,40}\brelated party\b|\brelated party transactions?\b.{0,200}\barm['’]?s?[- ]length\b|\btransactions?\b.{0,80}\brelated parties\b.{0,120}\barm['’]?s?[- ]length\b/i, not: /\bexcept\b|\bnot (?:at|on) (?:an )?arm|\bpolicy\b|\bensures?\b/i }],
  },
  pledge: {
    found: [{ in: 'COMPANY', find: /\bpromoters?\b.{0,200}\b(?:pledged|encumbered)\b.{0,120}\d|\d[\d,.]*\s*%?.{0,80}\b(?:pledged|encumbered)\b.{0,120}\bpromoters?\b/i, not: /\b(?:no|not|nil|none|neither)\b|philanthrop/i }],
    none: [{ in: 'COMPANY', find: /\b(?:no|none|not|nil)\b.{0,100}\b(?:pledged|encumbered)\b.{0,120}\bpromoters?\b|\b(?:no|none)\b.{0,60}\bpromoters?\b.{0,60}\b(?:pledged|encumbered)\b|\bpromoters?\b.{0,160}\b(?:no|not|nil|none)\b.{0,60}\b(?:pledged?|encumber\w*)\b/i }],
  },
  contingent: { found: [{ bare: true, table: true, find: /^.{0,60}?\bclaims? against the (?:company|bank|group)\b.{0,30}\bnot acknowledged as (?:a )?debts?(?=[\s^*#@:]*(?:As at)?$)/i }, { find: /\bclaims?\b.{0,60}\bnot acknowledged as (?:a )?debts?\b|\bnot acknowledged as (?:a )?debts?\b|\bcontingent liabilit(?:y|ies)\b.{0,200}(?:\b(?:amount|aggregat|in respect of)|not provided for\s*[-–:])/i, not: /\bDEA Fund\b|\bis (?:recognised|disclosed)\b|\bare (?:recognised|disclosed) when\b/i }], none: [{ find: /\b(?:no|not have any) contingent liabilit/i }] },
  tax: {
    found: [{ bare: true, find: /\bdemands? raised by (?:the )?(?:income )?tax\b.{0,80}\bdisputed\b/i }, { find: /\b(?:tax|excise|customs?|GST|VAT)\b.{0,240}\b(?:claims?|demands?|disputed?|appeals?|not acknowledged)\b/i, not: /\b(?:no|not material)\b.{0,40}\b(?:dues|disputed)\b|\bdeferred\b|\bpolicy\b|\bundisputed\b|\bpenalt(?:y|ies)\b|\badvance tax\b|\btax for the (?:year|quarter)\b|\bprofit (?:before|after) tax\b|\bdeducted at source\b/i }, { find: /\bnot acknowledged as debts?\s*[-–:]?\s*taxation\b/i }, { in: 'AUDIT', bare: true, find: /\bnot been deposited\b.{0,160}\bdisputes?\b/i, not: /\bno\b.{0,80}\bdues\b/i }],
    none: [{ in: 'AUDIT', find: /\bno (?:statutory )?dues\b.{0,300}\b(?:disputes?|not (?:been )?deposited)\b/i }],
  },
  restated: {
    found: [{ find: /\b(?:figures?|numbers?|comparatives?|comparative|prior[- ]period|previous (?:year|period)|earnings per share|financial statements|ratios?|information|revenue|results)\b.{0,240}\b(?:(?:has|have) been|were|was|are) (?:also )?restated\b/i, not: /\bnot\b.{0,40}\brestated\b|\bcomparative periods are restated\b|\bif at\b|\bis restated\b|\bcurrency\b|\bexchange rates?\b|\bBRSR\b|\bemissions?\b|\bdisclosures?\b|\bcompatib|\*\*|\bmethodology\b|\bcriteria for reporting\b|\bKPI\b|\bintensity\b|\bcomplaints?\b/i }],
    none: [{ find: /\bnot (?:been )?(?:revised or )?restated\b/i, not: /\bmethodology\b|\bKPI\b|\bemissions?\b/i }],
  },
  exceptional: { found: [{ find: /\bexceptional items?\b/i, not: /\b(?:before|after|and|excluding|prior to)\s+(?:tax\s+and\s+)?exceptional\b|\bbefore\b.{0,60}\bexceptional\b|\bno exceptional\b|\bpolicy\b|\bare (?:those|items)\b/i }], none: [{ find: /\b(?:no|not have any) exceptional items?\b/i }] },
  penalties: {
    found: [
      { in: 'COMPANY', find: /\b(?:penalt(?:y|ies)|fines?)\b.{0,60}?\b(?:was|were|has been|have been) (?:levied|imposed)\b.{0,60}\bby\b.{0,20}\b(?:RBI|Reserve Bank|SEBI|stock exchanges?|regulators?)\b|\b(?:RBI|Reserve Bank(?: of India)?|SEBI|Securities and Exchange Board|stock exchanges?|NSE|BSE|NSDL|CDSL|NPCI|IRDAI|Depository|regulators?)\b.{0,200}?\b(?:levied|imposed|issued)\b.{0,60}?\b(?:penalt(?:y|ies)|fines?)\b|\b(?:was|were|been|one|two|three|\d+)\b.{0,40}\b(?:penalt(?:y|ies)|fines?)\b.{0,80}?\b(?:levied|imposed)\b.{0,60}\b(?:by|from)\b.{0,20}\b(?:RBI|Reserve Bank|SEBI|stock exchanges?|NSE|BSE|NSDL|CDSL|NPCI|IRDAI|regulators?)\b/i,
        before: /\b(?:no|not|nil|none|neither|nor|without|any|may(?! \d)|can|could|would|should|shall|if|review|reversed|waived?|to study|terms of)\b/i, not: /\bservice related aspects\b|\b(?:no|nil)\b.{0,40}\b(?:penalt|fines?\b)/i },
      // The RBI has every bank print this row. The figure is more than nought.
      { in: 'COMPANY', find: /\bquantum of penalty imposed\s+(?=[\d,.]*[1-9])\d/i },
      // "No penalties, except as disclosed": the sentence says no, and there were some.
      { in: 'COMPANY', find: /\bno\b.{0,80}\b(?:penalt(?:y|ies)|strictures?)\b.{0,260}\bexcept\b/i },
    ],
    none: [{ in: 'COMPANY', find: /\bno\b (?:\w+ ){0,3}(?:penalt(?:y|ies)|strictures?|fines?)\b.{0,80}\b(?:imposed|levied|passed)\b|\bno\b (?:\w+ ){0,3}(?:penalt(?:y|ies)|strictures?)\b.{0,60}\b(?:SEBI|stock exchanges?)\b/i, not: /\bexcept\b/i }],
  },
  resigned: {
    found: [{ in: 'COMPANY', find: /(?<!\()\b(?:resigned|(?:letter of )?resignation|stepped down)\b/i, also: /\b(?:director|chair(?:man|person|woman)|chief executive|chief financial|CEO|CFO)\b/i, near: /\b(?:no|not|none|neither|entitled|shall|may(?! \d)|policy|notice|terminat\w+|in the event|past three|listed entit\w+|auditors?|sitting fees?|sub-?committee|(?:member|chair\w*) of the (?:\w+ ){0,4}committee)\b/i, not: /\bbrief profile\b|\bassociated with\b|\bcompletion of (?:his|her|their) (?:term|tenure)\b|\bgovernment of india\b|\bpartner\b|\bprogressively\b|\bappointment \/ resignation\b|\bgroup head\b|\bfrom \w+ 20\d\d to \w+ 20\d\d\b/i }],
    // "None of the independent directors resigned" says nothing about the finance chief, so it is not enough.
    none: [{ in: 'COMPANY', find: /\b(?:none of\b|no (?:key )?(?=director|managerial)).{0,80}\b(?:directors?|managerial personnel|KMP)\b.{0,80}\bresign(?:ed|ation)\b/i, not: /\bindependent\b/i }],
  },
};
const NEEDS_AMOUNT: ReadonlySet<WarningId> = new Set(['contingent', 'tax', 'exceptional', 'pledge']);
const NEEDS_DATE: ReadonlySet<WarningId> = new Set(['resigned']);

const LONGEST = 420;
/** No sentence is this long. What is, is a table, or made to be slow. */
const READ = 1500;
type Zone = Exclude<WarningPlace, 'COMPANY'>;
/** Which pages are the auditor's report, and on which accounts. Some reports print the accounts of group companies after their own. */
export function auditorPages(pages: ReadonlyMap<number, string>): Map<number, Zone> {
  const out = new Map<number, Zone>(), last = Math.max(0, ...pages.keys());
  let now: Zone | null = null, since = 0, own: string | null = null;
  let quiet = 0;
  for (let n = 1; n <= last; n += 1) {
    const text = pages.get(n) ?? '', opens = /\bwe\s+have\s+(?:jointly\s+)?audited\s+the\s+(?:accompanying\s+)?(?:standalone\s+|consolidated\s+)?(?:ind\s+as\s+)?financial\s+statements\b/i.test(text);
    const count = (r: RegExp) => text.match(r)?.length ?? 0, group = count(/\bconsolidated\b/gi), alone = count(/\bstandalone\b/gi);
    if (opens) { const said = /\bwe\s+have\s+(?:jointly\s+)?audited\s+the\s+([^.]{0,60}?)financial\s+statements/i.exec(text)?.[1] ?? ''; now = /consolidated/i.test(said) ? 'CONSOLIDATED' : /standalone/i.test(said) ? 'STANDALONE' : group > alone ? 'CONSOLIDATED' : 'STANDALONE'; since = n; quiet = 0;
      const to = /\bmembers\s+of\s+(?:the\s+)?([^.,\n]{3,70}?)\s+(?:limited|ltd)\b/i.exec(text)?.[1].toLowerCase().replace(/\W+/g, '') ?? null;
      if (now === 'STANDALONE' && own && to && to !== own) now = 'SUBSIDIARY';
      own ??= to; }
    else if (now) {
      const speaks = count(/\b(?:audit|auditors?|audited|auditor[’']s|our opinion|the order|clause|explanations given to us)\b/gi) >= 4;
      // A table of tax disputes stands in the middle of the report, on pages with hardly any words of the auditor.
      quiet = speaks ? 0 : quiet + 1;
      if (n - since > 22 || quiet > 2 || (!speaks && /^\s*(?:standalone |consolidated )?(?:balance sheet|statement of profit and loss|profit and loss account)\b/im.test(text))) { for (let i = 1; i < quiet; i += 1) if (!/\bour opinion\b/i.test(pages.get(n - i) ?? '')) out.delete(n - i); now = null; }
    }
    if (now) out.set(n, now);
  }
  return out;
}

const ENDS = /[.:;!?]["”’)]*$/, STARTS_NEW = /^(?:[•■▪●○◦‣✓➢*]|[-–—]\s|\(?(?:\d{1,2}|[a-z]|[ivx]{1,5})[.)]\s)/i, figures = (l: string) => { const w = l.split(' '); return w.filter((x) => /^[(₹`$-]*\d[\d,.]*[%)*]*$|^[-–—]$/.test(x)).length >= w.length * 0.5; };
const heading = (l: string) => l.length < 90 && l === l.toUpperCase() && /\p{Lu}{3}/u.test(l);
/** Printed columns are narrow, so a sentence runs over many lines. Here each is whole again, on its own line. */
export function wholeSentences(text: string): string {
  const out: string[] = [];
  let apart = false;
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    if (line === GONE) { apart = true; continue; }
    const last = apart ? undefined : out.at(-1);
    apart = false;
    if (last === undefined || ENDS.test(last) || STARTS_NEW.test(line) || heading(line) || heading(last) || figures(line) || figures(last)) out.push(line);
    else out[out.length - 1] = /\p{L}-$/u.test(last) && /^\p{Ll}/u.test(line) ? last + line : `${last} ${line}`;
  }
  return out.join('\n');
}
/** The rupee sign of some fonts comes out as a letter or a backtick. */
const rupees = (s: string) => s.replace(/`(?=\s?\d)/g, '₹').replace(/(?<![\p{L}\d.,])[IHCJKDR¢](?=\s?\d{1,3}(?:,\d{2,3})+|\s?\d[\d.]*\s*(?:crores?|lakhs?|millions?|billions?)\b)/gu, '₹');

/** More figures than words: rows that ran together. */
const isTable = (s: string): boolean => { const w = s.split(' '); return w.length > 6 && w.filter((x) => /^[(₹`$-]*\d[\d,./-]*[%)*]*$|^[-–—]$/.test(x)).length > w.length * 0.3; };
/** One row of it: from its name to the name of the next. */
const row = (s: string, at: number): string => { const rest = s.slice(at), end = /\d\s+(?=(?:[IVX]+|\(?[a-z]\)|\d+\.)\s+\p{Lu}|\p{Lu}\p{Ll}{3,})/u.exec(rest); return rest.slice(0, Math.min(end ? end.index + 1 : 200, 200)).trim(); };

/** The part of a long sentence with the words that count, cut between words. Always an exact piece of the text. */
function cut(given: string, start: number, length: number): string {
  let text = given, at = start;
  // Half a sentence from the column before: it begins where the matter begins.
  if (/^\p{Ll}/u.test(text)) { text = text.slice(at); at = 0; }
  if (text.length <= LONGEST) return text;
  let from = Math.max(0, Math.min(at - 120, text.length - LONGEST)), to = Math.min(text.length, Math.max(from + LONGEST, at + Math.min(length, LONGEST - 120)));
  if (from > 0) from = text.indexOf(' ', from) + 1;
  if (to < text.length) to = text.lastIndexOf(' ', to);
  return text.slice(from, to);
}

const UNIT = String.raw`(?:crores?|cr\b|lakhs?|lacs?|millions?|mn\b|billions?|bn\b|thousands?|/-|\(Rupees)`;
/** An amount with nothing beside it that says how much one is. A date, a share, a count of shares and "₹ 1,000/-" are clear. */
const BARE = new RegExp(String.raw`(?:[₹$]\s?\d[\d,]*(?:\.\d+)?|(?<![\d.,/])\d{1,3}(?:,\d{2,3})+(?:\.\d+)?)(?![\d,.]*\d)(?!\s*(?:${UNIT}|%|(?:equity |ordinary |preference )?shares\b|employees\b))`, 'i');
const IN_TABLE = new RegExp(`${ROW.source}|\\b(?:taxation|others)\\s+\\d[\\d,.]*\\s+\\d`, 'i');
/** The words end where a table begins. */
const ANNOUNCES = /\b(?:given below|as below|as follows|as under|the following|following table)\s*[:.]?-?$/i;
/** "Rs." at the end of a piece is no end of a sentence. */
const joined = (list: readonly { text: string }[]): string[] => list.reduce<string[]>((out, { text }) => { if (/\b(?:Rs|INR|No|Nos|w\.e\.f)\.$/.test(out.at(-1) ?? '')) out[out.length - 1] += ` ${text}`; else out.push(text); return out; }, []);

export function findWarnings(parts: readonly Part[]): WarningsIn {
  const pages = new Map<number, string>();
  for (const p of parts) if (p.page !== null) pages.set(p.page, `${pages.get(p.page) ?? ''}\n${p.text}`);
  const audit = auditorPages(pages), clean = furnitureOf(pages), units = new Map([...pages].map(([n, text]) => [n, unitsOf(text)]));
  const hits = new Map<WarningId, { found: WarningQuote[]; none: WarningQuote[] }>(WARNING_IDS.map((id) => [id, { found: [], none: [] }])), seen = new Set<string>(), gone = new Set<string>();
  for (const part of parts) {
    if (part.page === null) continue;
    const place: WarningPlace = audit.get(part.page) ?? 'COMPANY';
    const page = pages.get(part.page)!;
    for (const text of joined(pieces(wholeSentences(clean(part.page, sanitiseDocument(part.text).text))))) {
      if (text.length < 25 || text.includes(REMOVED_MARK) || STANDARD.test(text.slice(0, READ))) continue;
      const one = text.slice(0, READ).replace(/\s+/g, ' ');
      for (const id of WARNING_IDS) for (const side of ['found', 'none'] as const) for (const rule of RULES[id][side]) {
        if (rule.in && (rule.in === 'AUDIT') !== (place !== 'COMPANY')) continue;
        // What is clean at a group company says nothing about the company itself.
        if (side === 'none' && place === 'SUBSIDIARY') continue;
        const m = rule.find.exec(one);
        if (!m || (rule.also && !rule.also.test(one)) || rule.not?.test(one) || rule.before?.test(one.slice(0, m.index + m[0].length)) || rule.near?.test(one.slice(Math.max(0, m.index - 110), m.index + m[0].length + 110))) continue;
        if (side === 'found' && ((NEEDS_AMOUNT.has(id) && !rule.bare && !MONEY.test(one) && !ROW.test(one)) || (id !== 'contingent' && (isTable(one) || (one.match(/\b(?:Commissioner|Tribunal|Appellate|Present)\b/g)?.length ?? 0) > 2)) || (NEEDS_DATE.has(id) && !/\b20\d\d\b/.test(one)))) continue;
        const quoted = rupees((id === 'contingent' || id === 'tax') && /^[^.]{0,120}\d[\d,.]+\s+\d/.test(one.slice(m.index).replace(/\b(?:\d{1,2} )?(?:January|February|March|April|May|June|July|August|September|October|November|December)\b[ ,]*(?:\d{1,2}, )?20\d\d/g, 'date')) ? row(one, m.index) : cut(one, m.index, m[0].length)), key = `${id}${side}${place}${quoted.toLowerCase().replace(/\W+/g, '').slice(0, 160)}`;
        if (seen.has(key)) break;
        seen.add(key);
        // The same resignation stands on many pages. It is known by the name nearest to the word, or by its date.
        if (id === 'resigned' && side === 'found') {
          const nearest = (list: { at: number; key: string }[]) => list.sort((a, b) => Math.abs(a.at - m.index) - Math.abs(b.at - m.index))[0]?.key;
          const who = nearest([...one.matchAll(/\b(?:Mr|Ms|Mrs|Dr|Shri|Smt)\.?\s+((?:\p{Lu}[\p{L}.'’]*\s+){0,3}\p{Lu}[\p{L}'’]+)/gu)].map((x) => ({ at: x.index, key: x[1].split(/\s+/).at(-1)!.toLowerCase() }))), day = nearest(datesIn(one).map((d) => ({ at: d.at, key: d.date })));
          if ((who && gone.has(who)) || (!who && (day ? gone.has(day) : gone.size))) break;
          for (const k of [who, day]) if (k) gone.add(k);
        }
        // Parts of a page overlap, so one sentence can come twice, once without its start. The whole one stays.
        const list = hits.get(id)![side], twice = list.findIndex((q) => q.page === part.page && (q.quote.includes(quoted) || quoted.includes(q.quote)));
        if (twice >= 0) { if (quoted.length > list[twice].quote.length) list[twice].quote = quoted; break; }
        const after = page.slice(Math.max(0, page.lastIndexOf(quoted.slice(-25)))).slice(0, 700);
        if (rule.table && (after.match(/\d[\d,]*\.?\d*/g)?.length ?? 0) < 4) continue;
        const table = rule.table || /\bnot acknowledged as (?:a )?debts?$/i.test(quoted) ? { table: part.page } : ANNOUNCES.test(quoted) ? { table: (page.slice(Math.max(0, page.lastIndexOf(quoted.slice(-25)))).match(/\d[\d,.]*/g)?.length ?? 0) > 5 ? part.page : part.page + 1 } : {};
        const inTable = IN_TABLE.test(quoted) || isTable(quoted) || /\d[\d,.]*\)?\s+(?:\d[\d,.]*|[-–])$/.test(quoted), unit = BARE.test(quoted) || IN_TABLE.test(quoted) ? { unit: units.get(part.page)!(inTable ? quoted : null) } : {};
        list.push({ page: part.page, place, quote: quoted, ...unit, ...table });
        break;
      }
    }
  }
  return { v: WARNINGS_VERSION, audited: audit.size > 0, items: WARNING_IDS.map((id) => { const h = hits.get(id)!; return { id, found: h.found.slice(0, 40), none: h.none.slice(0, 40) }; }) };
}
