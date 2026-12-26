import type { WarningId, WarningPlace } from '../../../contracts/warnings.ts';

/**
 * When may we say that the report denies something? Only for a whole sentence, without conditions, on exactly this subject,
 * by the one who can say it, and only while nothing else in the report points the other way. To say "none" where there is
 * something is the one mistake this check must not make, so every doubt ends in "look here" or "we did not find it". Pure.
 */

/** A condition, an exception or a pointer to somewhere else. The denial is then not the whole story. */
const CONDITION = /\b(?:except\w*|save (?:and except|as|for)|other than|apart from|barring|excluding|subject to|however|although|though|but|unless|generally|disclosed (?:in|to|under|elsewhere)|(?:mentioned|stated|reported|described|detailed|given|referred|listed) (?:in|to|under|above|below|elsewhere|earlier)|refer(?: to)?\b|as (?:follows|under|below)|wherever|to the extent|so far as)\b/i;
/** The next sentence takes it back. */
export const TAKES_BACK = /^\W*(?:however|except\w*|save|but|other than|further to this|nevertheless|subject to|although|the following)\b/i;

interface Denial { by: readonly WarningPlace[]; says: RegExp; not?: RegExp }
const OWN = ['STANDALONE', 'CONSOLIDATED'] as const;
/** What an opinion on controls rests on. "Stated in the Guidance Note" looks like a pointer elsewhere and is none. Only these words are passed over: an exception inside or behind them still counts. */
const BASIS = /\b(?:based on|considering|as (?:stated|specified) in)\b.{0,300}?\bguidance note\b/gi, EXCEPTION = /\b(?:except\w*|save|other than|apart from|excluding|subject to|however|although|though|but|unless|weakness\w*|deficienc\w*)\b/i;
const withoutBasis = (text: string): string => text.replace(BASIS, (m) => (EXCEPTION.test(m) ? m : ' '));
/** A rule or a promise. It says nothing about what happened. */
const RULE = /\b(?:shall|should|must|may(?! \d)|might|could|would|can|will|ought|unless|without|polic(?:y|ies)|(?:is|are) to be|if|in case|whether|whenever)\b/i;
/** Subjects without a line here cannot be denied: no sentence of a report covers them whole. */
const DENIALS: Partial<Record<WarningId, readonly Denial[]>> = {
  opinion: [{ by: ['COMPANY'], says: /\b(?:statutory auditors?|auditors?['’]s? report|auditors['’] report)\b.{0,160}\b(?:not contain(?:s|ed)? any|no|free (?:of|from)(?: any)?)\b.{0,40}\bqualifications?\b.{0,60}\b(?:adverse|disclaimers?)\b|\bno qualifications?\b.{0,60}\badverse\b.{0,80}\b(?:statutory auditors?|auditors['’]s? report)\b/i, not: /\bsecretarial\b|\bcost audit|\binternal audit/i }],
  'going-concern': [{ by: ['STANDALONE'], says: /\bnothing has come to our attention\b.{0,60}\bcauses us to believe\b.{0,60}\bmaterial uncertainty exists\b.{0,160}\bnot capable of meeting its liabilities\b/i }],
  'auditor-change': [{ by: ['STANDALONE'], says: /\bno resignation of (?:the )?statutory auditors?\b.{0,40}\bduring the (?:financial )?year\b/i }],
  controls: [{ by: OWN, says: /\bin our opinion\b.{0,260}\badequate internal financial controls?\b.{0,300}\bwere operating effectively\b/i }],
  dues: [{ by: ['STANDALONE'], says: /\bundisputed statutory dues\b.{0,420}\bhave been regularly (?:deposited|paid)\b|\bregular in depositing\b.{0,60}\bundisputed statutory dues\b/i }],
  loans: [{ by: ['STANDALONE'], says: /\b(?:has not|has neither|not)\b.{0,140}\b(?:granted|provided|made|given)\b.{0,140}\bloans?\b.{0,140}\bto (?:any )?(?:companies|company)\b.{0,100}\bother part(?:y|ies)\b/i, not: /\brepayable on demand\b|\bsections? 18[56]\b/i }],
  fraud: [{ by: ['STANDALONE'], says: /\bno fraud by the company\b.{0,30}\bno (?:material )?fraud on the company\b.{0,40}\b(?:noticed|reported)\b|\bno fraud (?:by|on) the company (?:or|and) (?:on|by) the company\b.{0,40}\b(?:noticed|reported)\b/i }],
  defaults: [{ by: ['STANDALONE'], says: /\b(?:has|have) not defaulted in (?:the )?repayment of (?:any )?(?:loans?|dues)\b.{0,160}\blenders?\b|\bhas not defaulted in (?:the )?repayment of loans or (?:other )?borrowings\b/i }],
  related: [{ by: ['COMPANY'], says: /\ball\b.{0,40}\brelated part(?:y|ies)\b.{0,160}\barm['’]?s?[- ]length\b.{0,80}\bordinary course\b|\ball\b.{0,40}\brelated part(?:y|ies)\b.{0,160}\bordinary course\b.{0,80}\barm['’]?s?[- ]length\b/i, not: /\bpolicy\b|\bensure|\bshould\b|\bmust\b/i }],
  pledge: [{ by: ['COMPANY'], says: /\b(?:none|no)\b.{0,40}\b(?:shares?|shareholding)\b.{0,60}\bpromoters?\b.{0,80}\b(?:pledged|encumbered)\b|\bpromoters?\b.{0,80}\b(?:have|has) not\b.{0,20}\b(?:pledged|encumbered)\b/i }],
  contingent: [{ by: ['COMPANY'], says: /\b(?:the company|there (?:are|were)|company)\b.{0,20}\b(?:no|not have any)\b (?:material )?contingent liabilit/i }],
  tax: [{ by: ['STANDALONE'], says: /\bno (?:statutory )?dues\b.{0,300}\bnot been deposited\b.{0,60}\bdisputes?\b/i }],
  exceptional: [{ by: ['COMPANY'], says: /\b(?:there (?:are|were)|has|had) no exceptional items?\b.{0,40}\b(?:during|in|for) the (?:financial )?year\b/i }],
  resigned: [{ by: ['COMPANY'], says: /\b(?:none of the|no)\b directors?\b.{0,40}\b(?:key managerial|KMP)\b.{0,60}\bresign(?:ed|ation)\b/i, not: /\bindependent\b/i }],
  penalties: [{ by: ['COMPANY'], says: /\bno\b (?:\w+ ){0,3}(?:penalt(?:y|ies)|strictures?|fines?)\b.{0,100}\b(?:imposed|levied)\b/i }],
};
/**
 * A denial for part of the subject only: about one regulator, one law or one kind of matter. It is shown as something to look
 * at, never as "none". `before` is for a heading that stands above the sentence.
 */
const MARKETS = /\bcapital markets?\b|\bSEBI\b|\bstock exchanges?\b|\blisting (?:regulations|agreement)\b/i;
const NARROW: Partial<Record<WarningId, { text: RegExp; before: RegExp }>> = { penalties: { before: MARKETS, text: new RegExp(`${MARKETS.source}|\\b(?:RBI|Reserve Bank|IRDAI?|PFRDA|NPCI|CCI|NHB|TRAI|NGT)\\b|\\bby (?!any (?:regulat|statutory|authorit|government|court))|\\b(?:under|relating to|related to|pertaining to|in respect of|with respect to|in relation to|on account of|for (?:violat|non|delay|breach))`, 'i') } };
const NARROW_SAYS: Partial<Record<WarningId, RegExp>> = { penalties: /\bno\b (?:\w+ ){0,3}(?:penalt(?:y|ies)|strictures?|fines?|non-?compliances?)\b.{0,200}\b(?:imposed|levied|passed|capital markets?)\b/i };

export type Verdict = 'WHOLE' | 'NARROW' | null;
export interface Said { id: WarningId; place: WarningPlace; text: string; /** What follows it on the page or, where the text is cut, in the next part. */ next: readonly string[]; /** The words that stand before it on the page. */ before: string; year: number | null }
/** What a sentence denies of this subject, and where in it. */
export function denies({ id, place, text, next, before, year }: Said): { verdict: Verdict; at: number } | null {
  const whole = /^\W*(?:\p{Lu}|\([a-z\d]{1,4}\)|[ivx]+\.)/u.test(text) && /[.;:]["”’)]*$/.test(text) && !text.endsWith(':');
  // Another year than that of the report: "FY 2022-23: no penalties".
  const other = year !== null && /\b20\d\d\b/.test(text) && ![...text.matchAll(/\b20(\d\d)\b(?:\s?[-–]\s?(\d\d)\b)?/g)].some((m) => 2000 + Number(m[2] ?? m[1]) === year);
  if (NARROW_SAYS[id]?.test(text) && place === 'COMPANY' && (NARROW[id]!.text.test(text) || NARROW[id]!.before.test(before)) && !CONDITION.test(text) && !RULE.test(text)) return { verdict: 'NARROW', at: NARROW_SAYS[id]!.exec(text)!.index };
  for (const d of DENIALS[id] ?? []) if (d.by.includes(place) && d.says.test(text) && !d.not?.test(text)) return { at: d.says.exec(text)!.index, verdict: whole && !other && !RULE.test(text) && !CONDITION.test(withoutBasis(text)) && !next.some((n) => TAKES_BACK.test(n)) ? 'WHOLE' : null };
  return null;
}

/**
 * The auditor of the group also lists what the auditors of its companies remarked. "No qualification" in the board's report
 * does not speak of those. So where there is a report on the group, it has to say itself that there were none.
 */
export const NO_REMARKS = /\b(?:no|not been any)\b.{0,20}\b(?:qualifications?|adverse remarks?|unfavou?rable)\b.{0,220}\b(?:CARO|order\b)/i;

/** Words that would stand near the thing if there were one. Cheap and wide. They prove nothing, and the page says so. */
const SIGNS: Partial<Record<WarningId, RegExp>> = {
  opinion: /\b(?:qualified|adverse|modified) opinion\b(?!\s*\(?s?\)? in\b)|\bdisclaimer of opinion\b|\bbasis for (?:qualified|adverse|disclaimer)|\b(?:unfavou?rable (?:answers?|remarks?)|qualifications? or adverse remarks?|adverse remarks?)\b.{0,260}\b(?:CARO|auditor['’]?s report\)? order|respective auditors?|are\b)|\b(?:CARO|auditor['’]?s report\)? order)\b.{0,200}\b(?:unfavou?rable|adverse remarks?)\b/i,
  'going-concern': /\b(?:accumulated losses|net ?worth (?:is|has been|was)? ?(?:fully |completely |substantially )?eroded|significant doubt|negative net ?worth|current liabilities exceed|letter of (?:financial )?support|financial support from|going concern basis (?:is|has been|was) (?:considered )?appropriate|not a going concern|ceased (?:to carry on )?operations|insolvency (?:resolution|proceedings?) (?:against|of|initiated))\b/i,
  'auditor-change': /\b(?:predecessor|erstwhile|previous|retiring|outgoing) (?:joint )?(?:statutory )?auditors?\b|\b(?:appoint(?:ed|ment)|appointing)\b.{0,160}\bstatutory auditors?\b.{0,160}\b(?:in place of|first term|in the casual vacancy)\b|\brecommended\b.{0,120}\bappointment\b.{0,160}\bstatutory auditors?\b|\bstatutory auditors?\b.{0,160}\b(?:in place of|casual vacancy|completion of|will retire|shall retire|retires?|cease to|expir\w+)\b|\b(?:were|was|been) audited by (?:another|the (?:predecessor|previous|erstwhile))\b/i,
  controls: /(?<!\bany )\bmaterial weakness(?:es)?\b(?! in the internal controls;)|(?<!\bany )\bsignificant deficienc|\binternal (?:financial )?controls?\b.{0,120}\b(?:not (?:operating|effective|adequate)|need(?:s|ed)? (?:to be )?(?:strengthen|improve)|inadequate|lapses?|qualified|modified|weak)\b|\baudit trail\b.{0,240}\b(?:not (?:been )?(?:enabled|available|maintained|operat\w+|preserved)|except|did not|was not|were not|has not)\b|\bexcept\b.{0,300}\baudit trail\b/i,
  dues: /\bdelays? in\b.{0,60}\b(?:deposit|remit|payment of (?:statutory|tax|provident))|\b(?:slight|serious|few|some|certain) delays?\b|\bnot (?:been )?(?:generally )?regular\b|\bin arrears\b.{0,200}\b(?:as (?:follows|under|below)|given below|except)\b|\bundisputed (?:statutory|dues|amounts?)\b.{0,300}\b(?:except|as follows|as under|given below)\b/i,
  loans: /\binter[- ]?corporate (?:deposits?|loans?)\b.{0,100}\b(?:subsidiar|related|group|associate|fellow|promoter)|\bloans?(?: and advances)? (?:given |granted |provided |extended )?to (?:its |the |a |an |our |certain |wholly[- ]owned |step[- ]down )*(?:subsidiar(?:y|ies)|related part(?:y|ies)|associates?|joint ventures?|group compan(?:y|ies)|fellow subsidiar\w+|body corporates?|bodies corporate|directors?)\b|\b(?:granted|provided|given)\b.{0,60}\bloans?\b.{0,120}\bsubsidiar|\bstood guarantees?\b|\bguarantees? (?:given|provided|issued)\b.{0,80}\b(?:subsidiar|associate|joint venture|related)/i,
  fraud: /\bfrauds?\b.{0,120}(?:[₹`]|\bRs\.?|\bcrores?\b|\blakhs?\b|\bamount\w*\b.{0,30}\d)|\b\d+\b.{0,40}\bfrauds?\b|\bfrauds? (?:committed|perpetrated|detected|identified|noticed)\b|\b(?:embezzle\w*|misappropriat\w*|siphon\w*|defalcat\w*|forensic (?:audit|review|investigation)|cheating|fictitious|cyber ?fraud|vigilance case)\b/i,
  defaults: /\bdefaults?(?:ed)?\b.{0,80}\b(?:repay\w*|interest|instal?ments?|lenders?|debentures?|borrowings?)\b|\bdelays? in (?:re)?payment of (?:principal|interest|loans?|borrowings?|dues to)\b|\b(?:one[- ]time settlement|debt restructuring|restructur\w+ of (?:its )?(?:loans?|borrowings?|debt)|breach of (?:loan |financial |debt )?covenants?|overdue (?:principal|interest|loan|instal?ment))\b/i,
  related: /\bnot (?:at|on|on an|in) (?:an )?arm['’]?s?[- ]length\b|\bnot in (?:the )?ordinary course\b|\bmaterial (?:contracts?|related part(?:y|ies)|arrangements?)\b.{0,160}\b(?:as follows|given below|are as|approv\w+|entered|AOC)\b|\brelated part(?:y|ies)\b.{0,200}\b(?:except|other than|exceed\w*|material in nature|approval of (?:the )?(?:members|shareholders))\b/i,
  pledge: /\b(?:pledged?|encumber\w*|lien|non[- ]disposal undertaking)\b.{0,160}\bpromoters?\b|\bpromoters?\b.{0,200}\b(?:pledged?|encumber\w*|non[- ]disposal undertaking)\b/i,
  contingent: /\bcontingent liabilit|\bnot acknowledged as (?:a )?debts?\b|\b(?:bank |corporate |performance )?guarantees?\b.{0,80}\d|\bletters? of credit\b.{0,80}\d|\bpending litigations?\b/i,
  tax: /\b(?:tax|GST|excise|customs|VAT|service tax)\b.{0,200}\b(?:demands?|appeals?|disputed?|tribunal|commissioner|high court|show cause)\b|\bdisputed (?:statutory )?(?:dues|tax)/i,
  exceptional: /\bexceptional (?:items?|gain|loss|income|expense|charge)|\bone[- ]time (?:gain|loss|charge|provision|cost)|\bnon[- ]recurring\b/i,
  resigned: /\bresign(?:ed|ation|s)\b|\bstepp(?:ed|ing) down\b|\bceased to be (?:an? |the )?(?:\w+[- ]?){0,3}(?:director|chairman|chief|CFO|CEO)|\b(?:relinquish\w*|vacat\w+ (?:the )?office|withdr\w+ (?:the )?nomination)\b/i,
  penalties: /\b(?:penalt(?:y|ies)|fines|a fine|strictures?)\b.{0,120}(?:\b(?:imposed|levied|paid|order)\b|[₹`]|\bRs\b)|\b(?:imposed|levied|paid)\b.{0,80}\b(?:penalt(?:y|ies)|fines?)\b|\b(?:show[- ]cause notices?|settlement order|compounding order|adjudication order)\b/i,
};
/** Standard text around a subject: duties, policies, meanings and headings of a form. It says nothing about this company's year. */
export const DUTY = /\b(?:terms of reference|role of the|(?:is|are) responsible|responsibilit\w+|shall\b|should\b|must\b|may (?!\d)|might|could|would|can\b|if any|in case of|in the event|whether|potential(?:ly)?|risks?|mitigat\w+|to review|reviewing|reviews?\b|review of|overs(?:ee|ight)\w*|to ensure|ensur(?:e|es|ing)|polic(?:y|ies)|framework|mechanism|training|awareness|zero[- ]tolerance|prevent\w*|vigil|whistle ?blower|raise (?:their )?concerns?|grievances?|accounting polic\w+|is recognised|are recognised|is disclosed|are disclosed|recognises?\b|defined as|means\b|estimates?\b|judg(?:e)?ments?\b|standards? on auditing|key audit matters?|we (?:assessed|evaluated|obtained|tested|considered|read|performed|understood|examined)|our (?:audit )?procedures|during our audit|format|provide details|up to (?:rs|₹)|details of (?:fines|contracts|non-?compliance|any)|instance of|liquidated damages|valuation)\b/i;
const NEGATED = /\b(?:no|not|nor|neither|none|never|nil|without|n[.]?a[.]?|zero)\b/i;
/** These say no in their own words, and mean yes. */
const YES_IN_NO = /\bnot (?:at|on|on an|in|been|regular|enabled|operating|effective|adequate|available|maintained|acknowledged|a going)\b|\b(?:was|were|has|did) not\b.{0,60}\b(?:enabled|operat\w+|maintained|preserved|available)\b/i;
export function isSign(id: WarningId, text: string): RegExpExecArray | null {
  // "We did not come across any instance of the audit trail being tampered with" is in every report.
  if (id === 'controls' && /\btamper/i.test(text) && !/\bexcept/i.test(text)) return null;
  const m = SIGNS[id]?.exec(text);
  if (!m || DUTY.test(text)) return null;
  // A penalty for tax belongs to the tax disputes.
  if (id === 'penalties' && /\b(?:tax|GST|customs|excise)\b/i.test(text) && !/\b(?:RBI|SEBI|Reserve Bank|exchanges?)\b/.test(text)) return null;
  if (NEGATED.test(text.slice(Math.max(0, m.index - 120), m.index + m[0].length + 60)) && !YES_IN_NO.test(m[0]) && !/\bexcept|\bother than\b/i.test(text)) return null;
  return m;
}
