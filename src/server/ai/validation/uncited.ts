/** Text the reader sees without a source next to it. The model may pick from these, not write its own. */
export const SECTION_TITLES = [
  'What the numbers show', 'What the filings say', 'Growth and profit', 'Returns and margins', 'Cash', 'Debt and funding', 'Loans and lending quality', 'Accounting checks', 'Ownership', 'Valuation', 'What changed', 'How they compare', 'Risks the filings mention',
  'Management plans', 'Your holdings', 'Evidence that supports the company', 'Evidence to worry about', 'What the research found',
] as const;
export const DEFAULT_TITLE = 'What the sources show';
const key = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
const BY_KEY = new Map<string, string>([DEFAULT_TITLE, ...SECTION_TITLES].map((t) => [key(t), t]));

/** A listed title, or a listed title followed by a company of this run ("Cash: Example Bank"). Anything else becomes the default. */
export function safeTitle(title: string, companies: Iterable<string>): string {
  const plain = BY_KEY.get(key(title));
  if (plain) return plain;
  const names = [...companies];
  const parts = title.split(/\s*[:–—]\s*/);
  if (parts.length !== 2) return names.find((n) => n === title.trim()) ? `${DEFAULT_TITLE}: ${title.trim()}` : DEFAULT_TITLE;
  const [listed, company] = BY_KEY.has(key(parts[0])) ? parts : [parts[1], parts[0]];
  const known = BY_KEY.get(key(listed));
  const name = names.find((n) => n.toLowerCase() === company.trim().toLowerCase());
  return known && name ? `${known}: ${name}` : known ?? DEFAULT_TITLE;
}

/** Gaps our own code adds. They pass as they are. */
export const CODE_GAPS = {
  removedOne: 'We removed one statement because it did not match its source.', removedMany: 'We removed some statements because they did not match their sources.',
  unfinished: 'Part of the research did not finish.', noWriteUp: 'The final write-up did not finish, so these are the checked findings.',
} as const;
const CODE = new Set<string>(Object.values(CODE_GAPS));
export const isCodeGap = (gap: string) => CODE.has(gap);

const MISSING = /^(?:there\s+(?:is|are)\s+)?(?:(?:no|not\s+enough)\s+((?:[^.;:]|(?<=\b(?:dr|st|ltd|co))\.){3,80}?)(?:\s+(?:is|are|was|were)\s+(?:available|given|found|reported|disclosed)(?:\s+in\s+the\s+(?:sources|filings|evidence|documents?|call|transcript|release|presentation))?|\s+in\s+the\s+(?:sources|filings|evidence|documents?|call|transcript|release|presentation))?|((?:[^.;:]|(?<=\b(?:dr|st|ltd|co))\.){3,80}?)\s+(?:is|are|was|were)\s+(?:not|unavailable|missing)(?:\s+(?:available|given|found|reported|disclosed|covered|mentioned|split\s+out|included))?(?:\s+(?:in|by|from)\s+the\s+(?:sources|filings|evidence|company|reports?|documents?|call|transcript|release|presentation))?(?:\s+we\s+have)?)\.?$/i;
/** Reads "<thing> is not in the sources", also of "Dr. Reddy's", and returns the thing. Null when the sentence says anything more. */
export function gapSubject(gap: string): string | null {
  const m = MISSING.exec(gap.trim());
  const subject = (m?.[1] ?? m?.[2])?.trim();
  // A verb inside the "thing" would smuggle a statement in: "The auditor resigned and data".
  if (!subject || subject.split(/\s+/).length > 9 || /\b(?:is|are|was|were|has|have|had|did|does|that|which|because|after|while|but|will|would|may|might)\b/i.test(subject)) return null;
  return subject;
}
export const renderGap = (subject: string) => `Not in the sources we have: ${!/^\p{Lu}\p{Ll}/u.test(subject) || /^[A-Z]{2,}|^\p{Lu}\p{L}+\s+\p{Lu}/u.test(subject) ? subject : subject.charAt(0).toLowerCase() + subject.slice(1)}.`;
