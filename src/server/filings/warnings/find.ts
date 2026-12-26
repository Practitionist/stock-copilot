import { WARNING_IDS, WARNINGS_VERSION, type WarningId, type WarningPlace, type WarningQuote, type WarningsIn } from '../../../contracts/warnings.ts';
import { furnitureOf, GONE, unitsOf } from './page.ts';
import { pieces } from '../../ai/evidence/sentences.ts';
import { denies, DUTY, isSign, NO_REMARKS } from './deny.ts';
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

const RULES: Record<WarningId, { found: Rule[] }> = {
  opinion: {
    found: [
      { in: 'AUDIT', find: /\bexcept for the (?:possible )?effects? of the matters?\b|\bwe do not express an opinion on the\b|\bdo(?:es)? not give a true and fair view\b|\b(?:our|we have (?:issued|expressed)) an? (?:qualified|adverse) opinion\b/i, not: /internal financial controls/i },
      { find: /\b(?:given|gave|issued|expressed|contains?) (?:a |an )?(?:qualified|adverse) (?:audit )?opinion\b|\b(?:the )?qualified opinion issued\b/i, not: /internal financial controls (?:with|over)/i },
    ],
  },
  emphasis: { found: [{ find: /\bwithout (?:qualifying|modifying) our (?:opinion|report)\b.{0,80}\bdraw attention\b/i }, { in: 'AUDIT', find: /\b(?:we|the auditors?) (?:also )?(?:draw|drawn|invite) (?:your )?attention to\b/i }], },
  'going-concern': {
    found: [{ find: /\bmaterial uncertainty\b.{0,160}\b(?:going concern|significant doubt)\b|\b(?:cast|raise)s? significant doubt\b/i, not: /\bnothing has come\b|\bno material uncertainty\b|\bdoes not exist\b|\bwhether\b|\bmay cast\b.*\bif\b/i }],
  },
  'key-matters': { found: [{ in: 'AUDIT', find: /\bdetermined the matters? described below\b.{0,80}\bkey audit matters?\b|\bkey audit matters? (?:is a matter|are those matters)\b/i }], },
  'auditor-change': {
    found: [{ find: /\bauditors?\b.{0,80}\btendered (?:its|their|his) resignation\b|\bcasual vacancy\b.{0,120}\bauditors?\b/i, not: /\bif any\b|\bsecretarial\b|\bcost auditor/i }, { in: 'AUDIT', find: /\b(?:predecessor|erstwhile|previous)\b.{0,20}\bauditors?\b/i }, { find: /\bstatutory auditors?\b.{0,80}\b(?:has|have) resigned\b|\bresignation of (?:the )?(?:joint )?statutory auditors?\b/i, not: /\b(?:no|not|none|nil|if any|in case of|listed entity|if)\b/i }],
  },
  controls: {
    // The auditor has to say whether the books keep a record of every change to them.
    found: [{ in: 'AUDIT', find: /\baudit trail\b.{0,160}\b(?:was|were|is|has|had) not (?:been )?(?:enabled|activated|maintained|available|preserved)\b|\baudit trail\b.{0,260}\bexcept (?:that|for)\b/i, not: /\bnot (?:been )?tampered\b(?!.*\bexcept\b)/i }, { in: 'AUDIT', find: /\bmaterial weakness(?:es)? (?:has|have|was|were|is|are) (?:been )?(?:identified|reported|noted)\b|\bfollowing material weakness|\bqualified opinion\b.{0,200}\binternal financial controls?\b|\bnot operating effectively\b|\bdid not have an? adequate internal\b/i, not: /\bno material weakness/i }, { in: 'COMPANY', find: /\bqualified opinion\b.{0,120}\binternal financial controls?\b|\bmaterial weakness(?:es)? (?:in|was|were|has|have)\b/i, not: /\b(?:no|not|nor|neither|none|never|nil|without|any)\b/i }],
  },
  dues: {
    found: [{ in: 'AUDIT', find: /\b(?:slight |serious |some )?delays? in (?:a few|depositing|deposit|respect of|remitt\w+|payment)\b/i, not: /\bno (?:slight |serious )?delays?\b|investor education/i }, { in: 'AUDIT', find: /\bundisputed\b.{0,500}\b(?:outstanding|arrears|payable)\b.{0,300}\b(?:except|as follows|as under|given below|as below)\b|\b(?:slight |serious |some )?delays? in (?:a few|depositing|deposit|respect of|remitt\w+|payment)\b|\bnot (?:been )?(?:generally )?(?:been )?regular(?:ly)?\b.{0,40}\bdeposit|\b(?:significant|serious) delays\b/i, not: /\b(?:no|there (?:are|were) no) undisputed\b|\bno (?:delays?|slight)\b|investor education/i }],
  },
  loans: {
    found: [{ in: 'AUDIT', find: /\b(?:has|have) (?:made investments in,? )?(?:and )?(?:provided|granted|given) (?:\w+ ){0,3}loans?\b.{0,160}\b(?:guarantees?|subsidiar\w+|associates?|joint ventures?|related|companies|entities)\b.{0,60}(?:\b(?:as follows|as under|given below)\b|:$)|\bgranted (?:\w+ ){0,3}loans? to (?:an? |its )?(?:associate|subsidiar|joint venture)/i, not: NO }, { in: 'AUDIT', find: /\b(?:has|have) (?:also )?(?:stood|given|provided|issued) (?:\w+ ){0,2}guarantees?\b.{0,120}\b(?:subsidiar\w+|companies|associates?|joint ventures?|related part(?:y|ies))\b/i, not: NO }, { in: 'AUDIT', find: /\bhas (?:provided|granted|given|made) (?:\w+ ){0,3}loans?\b.{0,100}\bdetails\b.{0,30}\bgiven below\b/i, not: NO }, { in: 'AUDIT', find: /\b(?:granted|provided|given|made)\b.{0,120}\bloans?\b.{0,300}\b(?:related part(?:y|ies)|subsidiar(?:y|ies)|associates?|joint ventures?)\b|\bloans?\b.{0,200}\brepayable on demand\b/i, not: /\b(?:not|neither|no)\b|\bother than\b|\bdefault/i }],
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
  },
  defaults: { found: [{ in: 'COMPANY', find: /\b(?:company|subsidiary|group) (?:has|have|had) defaulted (?:in|on) (?:the )?(?:re)?payment\b/i, not: NO }, { in: 'AUDIT', find: /\b(?:has|have) defaulted\b|\bdefaults? in (?:the )?(?:re)?payment\b/i, not: /\bnot\b|\bno\b|\bwil?lful\b/i }], },
  related: {
    found: [{ in: 'COMPANY', find: /\bentered into (?:any )?material related party transactions?\b/i, not: NO }, { in: 'COMPANY', find: /\brelated party transactions?\b.{0,200}\barm['’]?s?[- ]length\b.{0,120}\bexcept\b/i }, { in: 'COMPANY', find: /\bnot (?:at|on|on an) arm['’]?s?[- ]length\b|\bmaterial related party transactions?\b.{0,160}\b(?:entered|undertaken|approved)\b/i, not: /\b(?:no|did not|has not|had not|none|nil|if)\b|\bpolicy\b|\bdetails of contracts\b/i }],
  },
  pledge: {
    found: [{ in: 'COMPANY', find: /\bpledge (?:has been|was|is) created\b.{0,60}\d.{0,80}\bpromoters?\b|\bshares pledged\b.{0,80}\bby (?:the )?promoters?\b.{0,60}\d/i, not: /\b(?:no|nil|none|not)\b/i }, { in: 'COMPANY', find: /\bpromoters?\b.{0,200}\b(?:pledged|encumbered)\b.{0,120}\d|\d[\d,.]*\s*%?.{0,80}\b(?:pledged|encumbered)\b.{0,120}\bpromoters?\b/i, not: /\b(?:no|not|nil|none|neither)\b|philanthrop/i }],
  },
  contingent: { found: [{ find: /\bclaims?\b.{0,60}\bnot acknowledged as (?:a )?debts?\b|\bnot acknowledged as (?:a )?debts?\b|\bcontingent liabilit(?:y|ies)\b.{0,200}(?:\b(?:amount|aggregat|in respect of)|not provided for\s*[-–:])/i, not: /\bDEA Fund\b|\bis (?:recognised|disclosed)\b|\bare (?:recognised|disclosed) when\b/i }, { bare: true, table: true, find: /\bclaims? against the (?:company|bank|group)\b.{0,60}\bnot acknowledged as (?:a )?debts?/i, not: /\bis (?:recognised|disclosed)\b|\bdisclosed when\b/i }], },
  tax: {
    found: [{ in: 'AUDIT', bare: true, find: /\bnot (?:been )?deposited\b.{0,120}\bdisputes?\b.{0,40}\b(?:except|other than)\b/i }, { bare: true, find: /\bdemands? raised by (?:the )?(?:income )?tax\b.{0,80}\bdisputed\b/i }, { find: /\b(?:tax|excise|customs?|GST|VAT)\b.{0,240}\b(?:claims?|demands?|disputed?|appeals?|not acknowledged)\b/i, not: /\b(?:no|not material)\b.{0,40}\b(?:dues|disputed)\b|\bdeferred\b|\bpolicy\b|\bundisputed\b|\bpenalt(?:y|ies)\b|\badvance tax\b|\btax for the (?:year|quarter)\b|\bprofit (?:before|after) tax\b|\bdeducted at source\b/i }, { find: /\bnot acknowledged as debts?\s*[-–:]?\s*taxation\b/i }, { in: 'AUDIT', bare: true, find: /\bnot been deposited\b.{0,160}\bdisputes?\b/i, not: /\bno\b.{0,80}\bdues\b/i }],
  },
  restated: {
    found: [{ find: /\b(?:figures?|numbers?|comparatives?|comparative|prior[- ]period|previous (?:year|period)|earnings per share|financial statements|ratios?|information|revenue|results)\b.{0,240}\b(?:(?:has|have) been|were|was|are) (?:also )?restated\b/i, not: /\bnot\b.{0,40}\brestated\b|\bcomparative periods are restated\b|\bif at\b|\bis restated\b|\bcurrency\b|\bexchange rates?\b|\bBRSR\b|\bemissions?\b|\bdisclosures?\b|\bcompatib|\*\*|\bmethodology\b|\bcriteria for reporting\b|\bKPI\b|\bintensity\b|\bcomplaints?\b/i }],
  },
  exceptional: { found: [{ bare: true, find: /^\W*exceptional items?\b[^a-z]{0,6}(?:\(?net\)?|Rs\.? ?(?:Mn|crores?|lakhs?)?)?[^a-z]{0,24}\d/i }, { find: /\bexceptional items?\b/i, not: /\b(?:before|after|and|excluding|prior to)\s+(?:tax\s+and\s+)?exceptional\b|\bbefore\b.{0,60}\bexceptional\b|\bno exceptional\b|\bpolicy\b|\bare (?:those|items)\b/i }], },
  penalties: {
    found: [
      { in: 'COMPANY', table: true, bare: true, find: /\b(?:penalties|strictures|fines)\b.{0,220}\b(?:are|is|were) as (?:follows|under)\s*:/i, not: /\bformat\b/i },
      { in: 'COMPANY', find: /\b(?:Competition Commission|CCI|DGCA|National Green Tribunal|NGT|Pollution Control Board|Registrar of Companies|ROC|CERC|SERC|TRAI|FSSAI|PFRDA|Enforcement Directorate)\b.{0,220}?\b(?:levied|imposed|imposing)\b.{0,60}?\b(?:penalt(?:y|ies)|fines?)\b/i, before: /\b(?:no|not|nil|any|may(?! \d)|could|if)\b/i },
      { in: 'COMPANY', find: /\bfines? of (?:Rs\.?|₹|INR|`) ?\d.{0,60}\b(?:levied|imposed)\b/i },
      { in: 'COMPANY', find: /\b(?:penalt(?:y|ies)|fines?)\b.{0,60}?\b(?:was|were|has been|have been) (?:levied|imposed)\b.{0,60}\bby\b.{0,20}\b(?:RBI|Reserve Bank|SEBI|stock exchanges?|regulators?)\b|\b(?:RBI|Reserve Bank(?: of India)?|SEBI|Securities and Exchange Board|stock exchanges?|NSE|BSE|NSDL|CDSL|NPCI|IRDAI|Depository|regulators?)\b.{0,200}?\b(?:levied|imposed|issued)\b.{0,60}?\b(?:penalt(?:y|ies)|fines?)\b|\b(?:was|were|been|one|two|three|\d+)\b.{0,40}\b(?:penalt(?:y|ies)|fines?)\b.{0,80}?\b(?:levied|imposed)\b.{0,60}\b(?:by|from)\b.{0,20}\b(?:RBI|Reserve Bank|SEBI|stock exchanges?|NSE|BSE|NSDL|CDSL|NPCI|IRDAI|regulators?)\b/i,
        before: /\b(?:no|not|nil|none|neither|nor|without|any|may(?! \d)|can|could|would|should|shall|if|review|reversed|waived?|to study|terms of)\b/i, not: /\bservice related aspects\b|\b(?:no|nil)\b.{0,40}\b(?:penalt|fines?\b)/i },
      // The RBI has every bank print this row. The figure is more than nought.
      { in: 'COMPANY', find: /\bquantum of penalty imposed\s+(?=[\d,.]*[1-9])\d/i },
      // "No penalties, except as disclosed": the sentence says no, and there were some.
      { in: 'COMPANY', find: /\bno\b.{0,80}\b(?:penalt(?:y|ies)|strictures?)\b.{0,260}\bexcept\b/i },
    ],
  },
  resigned: {
    found: [{ in: 'COMPANY', find: /(?<!\()\b(?:resigned|(?:letter of )?resignation|stepped down)\b/i, also: /\b(?:director|chair(?:man|person|woman)|chief executive|chief financial|CEO|CFO)\b/i, near: /\b(?:no|not|none|neither|entitled|shall|may(?! \d)|policy|notice|terminat\w+|in the event|past three|listed entit\w+|auditors?|sitting fees?|sub-?committee|(?:member|chair\w*) of the (?:\w+ ){0,4}committee)\b/i, not: /\bbrief profile\b|\bassociated with\b|\bcompletion of (?:his|her|their) (?:term|tenure)\b|\bgovernment of india\b|\bpartner\b|\bprogressively\b|\bappointment \/ resignation\b|\bgroup head\b|\bfrom \w+ 20\d\d to \w+ 20\d\d\b/i }],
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
/** The figures of a date are no amounts. */
const undated = (s: string): string => s.replace(/\b(?:\d{1,2} )?(?:January|February|March|April|May|June|July|August|September|October|November|December)\b[ ,]*(?:\d{1,2}, )?20\d\d/g, 'date');
/** The words end where a table begins. */
const ANNOUNCES = /\b(?:given below|as below|as follows|as under|the following|following table)\s*[:.]?-?$/i;
/** "Rs." at the end of a piece is no end of a sentence. */
const joined = (list: readonly { text: string }[]): string[] => list.reduce<string[]>((out, { text }) => { if (/\b(?:Rs|INR|No|Nos|w\.e\.f)\.$/.test(out.at(-1) ?? '')) out[out.length - 1] += ` ${text}`; else out.push(text); return out; }, []);

/** The year the accounts end in: the one most of its dates of 31 March, or of 31 December, name. */
function yearOf(pages: ReadonlyMap<number, string>): number | null {
  const count = new Map<number, number>();
  for (const text of pages.values()) for (const m of text.matchAll(/\b(?:31(?:st)?\s+(?:March|December)|(?:March|December)\s+31)\b,?\s+(20\d\d)\b/gi)) count.set(Number(m[1]), (count.get(Number(m[1])) ?? 0) + 1);
  const most = Math.max(0, ...count.values());
  return [...count].filter(([, n]) => n > most * 0.3).map(([y]) => y).sort((a, b) => b - a)[0] ?? null;
}
/** In these a lost "no" at the start of a broken sentence would turn the meaning round. Then the words are only a sign. */
const NEEDS_START: ReadonlySet<WarningId> = new Set(['fraud', 'controls', 'defaults', 'dues', 'loans', 'going-concern', 'penalties', 'auditor-change']);
const DUTIES_COUNT_NOT: ReadonlySet<WarningId> = new Set(['fraud', 'controls', 'auditor-change', 'penalties', 'defaults']);
/** "Mr. R. Menon" is Mr. Ravi Menon, and Mr. Arun Menon is not. */
const samePerson = (a: readonly string[], b: readonly string[]): boolean => (a[0].length === 1 || b[0].length === 1 ? a[0][0] === b[0][0] : a[0] === b[0]) && (a.length === 1 || b.length === 1 || a.slice(1).some((x) => x.length > 1 && b.includes(x)));
const KEPT = 40;
type Side = 'found' | 'none' | 'signs' | 'narrow';

export function findWarnings(parts: readonly Part[]): WarningsIn {
  const pages = new Map<number, string>();
  for (const p of parts) if (p.page !== null) pages.set(p.page, `${pages.get(p.page) ?? ''}\n${p.text}`);
  const audit = auditorPages(pages), clean = furnitureOf(pages), year = yearOf(pages), units = new Map([...pages].map(([n, text]) => [n, unitsOf(text)]));
  // Reports of group companies are printed behind the company's own, with the same sentences. From there on "the Company" is another one.
  // Their part begins with the report of their board, before their auditor speaks.
  const theirs = Math.min(Infinity, ...[...audit].flatMap(([n, z]) => (z === 'SUBSIDIARY' ? [n] : []))), ours = Math.max(0, ...[...audit].flatMap(([n, z]) => (z !== 'SUBSIDIARY' && n < theirs ? [n] : [])));
  const own = theirs === Infinity ? theirs : Math.min(theirs, ...[...pages].flatMap(([n, text]) => (n > ours && /\b(?:board|director)s?['’]?s?['’]? report\b|\byour directors\b/i.test(text) ? [n] : [])));
  let groupClean = ![...audit.values()].includes('CONSOLIDATED');
  const hits = new Map(WARNING_IDS.map((id) => [id, { found: [], none: [], signs: [], narrow: [] } as Record<Side, WarningQuote[]>])), seen = new Set<string>(), people: string[][] = [], days = new Set<string>();
  const sentences = parts.map((p) => (p.page === null ? [] : joined(pieces(wholeSentences(clean(p.page, sanitiseDocument(p.text).text)))).map((t) => t.slice(0, READ).replace(/\s+/g, ' '))));
  /** The sentence behind this one. At the end of a part the next part goes on, often by saying the last sentences again, or below a page header. */
  const behind = (p: number, n: number): string[] => {
    if (n + 1 < sentences[p].length) return [sentences[p][n + 1]];
    const next = sentences[p + 1] ?? [], again = next.findLastIndex((t) => t === sentences[p][n] || sentences[p][n].endsWith(t));
    // A header without a full stop runs into the sentence below it.
    return next.slice(again + 1, again + 1 + (again < 0 ? 3 : 1)).flatMap((t) => [t, ...(/\s(?:However|Except|Save|Nevertheless|Although|Subject to|Other than)\b.*$/.exec(t) ?? [])]);
  };
  for (const [p, part] of parts.entries()) {
    if (part.page === null) continue;
    const place: WarningPlace = audit.get(part.page) ?? 'COMPANY', page = pages.get(part.page)!;
    // People, water and emissions are counted anew every year. That is not a change of the accounts.
    const sustains = /business responsibility|\b(?:BRSR|NGRBC|GRI|GHG|scope [123])\b/i.test(page);
    const figuresAfter = (one: string, end: number): boolean => { const last = one.slice(Math.max(0, end - 25), end), at = page.replace(/\s/g, ' ').lastIndexOf(last); return ((at < 0 ? one.slice(end) : page.slice(at + last.length, at + 700)).match(/\d[\d,]*\.?\d*/g)?.length ?? 0) >= 4; };
    /** Keeps the words with their page and unit. False when we have them already. */
    const keep = (id: WarningId, side: Side, one: string, at: number, length: number, rule?: Rule): boolean => {
      const quoted = rupees((id === 'contingent' || id === 'tax') && side === 'found' && /^[^.]{0,120}\d[\d,.]+\s+\d/.test(undated(one.slice(at))) ? row(one, at) : cut(one, at, length)), key = `${id}${side}${place}${quoted.toLowerCase().replace(/\W+/g, '').slice(0, 160)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      // The same resignation stands on many pages. It is known by the name nearest to the word, or by its date.
      if (id === 'resigned' && side === 'found') {
        const nearest = (list: { at: number; key: string }[]) => list.sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0]?.key;
        const who = nearest([...one.matchAll(/\b(?:Mr|Ms|Mrs|Dr|Shri|Smt)\.?\s+((?:\p{Lu}[\p{L}.'’]*\s+){0,3}\p{Lu}[\p{L}'’]+)/gu)].map((x) => ({ at: x.index, key: x[1].toLowerCase().replace(/[.’']/g, ' ').trim() })))?.split(/\s+/), day = nearest(datesIn(one).map((d) => ({ at: d.at, key: d.date })));
        if (who ? people.some((k) => samePerson(k, who)) : day ? days.has(day) : people.length + days.size) return false;
        if (who) people.push(who);
        if (day) days.add(day);
      }
      // Parts of a page overlap, so one sentence can come twice, once without its start. The whole one stays.
      const list = hits.get(id)![side], twice = list.findIndex((q) => q.page === part.page && (q.quote.includes(quoted) || quoted.includes(q.quote)));
      if (twice >= 0) { if (quoted.length > list[twice].quote.length) list[twice].quote = quoted; return false; }
      const table = rule?.table || /\bnot acknowledged as (?:a )?debts?$/i.test(quoted) ? { table: part.page! } : ANNOUNCES.test(quoted) ? { table: (page.slice(Math.max(0, page.lastIndexOf(quoted.slice(-25)))).match(/\d[\d,.]*/g)?.length ?? 0) > 5 ? part.page! : part.page! + 1 } : {};
      const inTable = IN_TABLE.test(quoted) || isTable(quoted) || /\d[\d,.]*\)?\s+(?:\d[\d,.]*|[-–])$/.test(undated(quoted)), unit = BARE.test(quoted) || inTable ? { unit: units.get(part.page!)!(inTable ? quoted : null) } : {};
      list.push({ page: part.page!, place, quote: quoted, ...unit, ...table });
      return true;
    };
    const all = sentences[p];
    for (const [n, one] of all.entries()) {
      if (one.length < 25 || one.includes(REMOVED_MARK)) continue;
      if (place === 'CONSOLIDATED' && NO_REMARKS.test(one)) groupClean = true;
      const standard = STANDARD.test(one);
      for (const id of WARNING_IDS) {
        if (!standard) {
          let hit = false;
          for (const rule of RULES[id].found) {
            if (rule.in && (rule.in === 'AUDIT') !== (place !== 'COMPANY')) continue;
            const m = rule.find.exec(one);
            if (!m) continue;
            if (id === 'restated' && sustains) continue;
            // A one-off of six years ago, told again.
            if ((id === 'exceptional' || id === 'resigned') && year !== null && /\b20\d\d\b/.test(one) && ![...one.matchAll(/\b20(\d\d)\b/g)].some((y) => 2000 + Number(y[1]) >= year - 1)) continue;
            const end = m.index + m[0].length;
            if ((rule.also && !rule.also.test(one)) || rule.not?.test(one) || rule.before?.test(one.slice(Math.max(0, m.index - 80), end)) || rule.near?.test(one.slice(Math.max(0, m.index - 110), end + 110))) continue;
            if (DUTIES_COUNT_NOT.has(id) && place === 'COMPANY' && DUTY.test(one.slice(Math.max(0, m.index - 40), end))) continue;
            if ((NEEDS_AMOUNT.has(id) && !rule.bare && !MONEY.test(one) && !ROW.test(one)) || (id !== 'contingent' && (isTable(one) || (one.match(/\b(?:Commissioner|Tribunal|Appellate|Present)\b/g)?.length ?? 0) > 2)) || (NEEDS_DATE.has(id) && !/\b20\d\d\b/.test(one))) continue;
            // The name of a table with no figures behind it says nothing. Another rule may still fit the sentence.
            if (rule.table && !figuresAfter(one, m.index + m[0].length)) continue;
            hit = true;
            keep(id, NEEDS_START.has(id) && /^\p{Ll}/u.test(one) ? 'signs' : 'found', one, m.index, m[0].length, rule);
            break;
          }
          if (hit) continue;
        }
        const said = part.page < own || place !== 'COMPANY' ? denies({ id, place, text: one, next: behind(p, n), before: `${all[n - 2] ?? ''} ${all[n - 1] ?? ''}`, year }) : null;
        if (said?.verdict) keep(id, said.verdict === 'WHOLE' ? 'none' : 'narrow', one, said.at, LONGEST - 120);
        else if (!standard) { const m = isSign(id, one); if (m) keep(id, 'signs', one, m.index, m[0].length); }
      }
    }
  }
  const opinion = hits.get('opinion')!;
  if (!groupClean && !opinion.signs.length && !opinion.found.length) opinion.none = [];
  return { v: WARNINGS_VERSION, audited: audit.size > 0, items: WARNING_IDS.map((id) => { const h = hits.get(id)!; return { id, found: h.found.slice(0, KEPT), none: h.none.slice(0, KEPT), signs: h.signs.slice(0, KEPT), narrow: h.narrow.slice(0, KEPT) }; }) };
}
