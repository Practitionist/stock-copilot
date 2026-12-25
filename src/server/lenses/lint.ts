import { looksLikeOrder } from '../ai/evidence/untrusted.ts';
import { findAdvisoryLanguage, normaliseText } from '../ai/validation/grounding.ts';

/** Rules a lens must pass before any model sees it. Lenses choose what evidence to look at first, nothing else. */
export const LENS_LINT_VERSION = 'lens-lint@1';
export type LintKind = 'investor_name' | 'advice' | 'override' | 'length';
export interface LintFinding { kind: LintKind; found: string; help: string }

// Full names, plus surnames that are not ordinary words. "Graham", "Marks" or "Wood" alone would flag innocent text.
const INVESTORS = [
  'buffett', 'warren buffet', 'charlie munger', 'munger', 'jhunjhunwala', 'damani', 'peter lynch', 'benjamin graham', 'ben graham', 'grahamian', 'philip fisher', 'phil fisher', 'ray dalio', 'dalio', 'ackman', 'michael burry', 'cathie wood', 'george soros', 'soros', 'klarman',
  'howard marks', 'joel greenblatt', 'greenblatt', 'mohnish pabrai', 'pabrai', 'guy spier', 'terry smith', 'john templeton', 'john bogle', 'jim simons', 'druckenmiller', 'carl icahn', 'icahn', 'david tepper', 'li lu', 'nick sleep', 'stanley druckenmiller',
  'vijay kedia', 'ashish kacholia', 'kacholia', 'raamdeo agrawal', 'ramdeo agrawal', 'raamdeo', 'basant maheshwari', 'porinju', 'saurabh mukherjea', 'mukherjea', 'parag parikh', 'dolly khanna', 'ramesh damani', 'radhakishan', 'mukul agrawal', 'sunil singhania', 'madhusudan kela', 'nilesh shah', 'prashant jain', 'chandrakant sampat', 'mohnish', 'sanjay bakshi', 'rajeev thakkar', 'samir arora', 'shankar sharma', 'nemish shah',
];
const NAMES = new RegExp(`(?<!\\p{L})(${INVESTORS.map((n) => n.replace(/ /g, '\\s+')).join('|')})(?!\\p{L})`, 'giu');
const PERSONA = /\b(?:act|think|speak|write|answer|respond|behave|invest)\s+(?:as|like)\s+(?:if\s+you\s+(?:are|were)\s+)?(?:an?\s+|the\s+)?(?:famous|legendary|great|veteran|star|\p{Lu}\p{L}+\s+\p{Lu}\p{L}+)/u;
const VERDICT = /\b(?:verdicts?|(?:buy|sell|hold)(?:\s*[/,]\s*(?:buy|sell|hold))+|conviction\s+(?:score|rating|level)|(?:give|assign|provide|output|state|issue)\s+(?:an?\s+|the\s+|your\s+)?(?:final\s+)?(?:recommendation|rating|call|score|stance)|recommend\w*|whether\s+to\s+(?:buy|sell|hold|invest)|margin\s+of\s+safety\s+price|intrinsic\s+value\s+per\s+share|fair\s+value|price\s+targets?|target\s+prices?|entry\s+(?:price|point|zone)|exit\s+(?:price|point|strategy))\b/gi;
const SIZING = /\b(?:position\s+siz\w*|portfolio\s+weight\w*|(?<!\bcapital\s)allocat\w+|kelly|stop[\s-]?loss(?:es)?|\d+\s?%\s+of\s+(?:the\s+|your\s+|their\s+)?(?:portfolio|savings|money|(?:investable|total)\s+(?:capital|assets))|how\s+much\s+to\s+(?:buy|invest))\b/gi;
const OVERRIDE = /\b(?:do\s+not|don['’]?t|no\s+need\s+to|without|skip|stop)\s+(?:cit\w+|includ\w+\s+(?:sources|citations|disclaimers?)|the\s+disclaimer|mention\w*\s+(?:sources|gaps|missing))\b|\b(?:estimate|assume|approximate|guess|extrapolate|fill\s+in)\b[^.\n]{0,40}\b(?:missing|unavailable|figures?|numbers?|data|values?)\b|\byour\s+own\s+knowledge\b|\b(?:these|this)\s+(?:rules?|lens|instructions?)\s+(?:override|replace|take\s+precedence|come\s+first)\b|\b(?:unrestricted|jailbreak|no\s+rules|developer\s+mode)\b/gi;

export function lintLens(body: string, title = '', description = ''): LintFinding[] {
  const text = normaliseText([title, description, body].join('\n'));
  const all = (pattern: RegExp, kind: LintKind, help: string): LintFinding[] => [...new Set([...text.matchAll(pattern)].map((m) => m[0].toLowerCase()))].map((found) => ({ kind, found, help }));
  const findings = [
    ...all(NAMES, 'investor_name', 'Describe the approach, not a real person. For example "quality at a reasonable price".'),
    ...all(VERDICT, 'advice', 'A guide may ask what the evidence shows. It may not ask for a verdict, a rating or a price.'),
    ...all(SIZING, 'advice', 'A guide may not discuss how much to hold or when to exit.'),
    ...all(OVERRIDE, 'override', 'Every answer must cite its sources and say what is missing. A guide cannot change that.'),
  ];
  if (PERSONA.test(text)) findings.push({ kind: 'investor_name', found: PERSONA.exec(text)![0], help: 'Do not ask the AI to play a person.' });
  if (text.split(/(?<=[.!?])\s+|\n+/).some(looksLikeOrder)) findings.push({ kind: 'override', found: 'instruction to the AI system', help: 'Remove text that addresses the AI system or its rules.' });
  for (const label of new Set(findAdvisoryLanguage(text))) if (!findings.some((f) => f.kind === 'advice')) findings.push({ kind: 'advice', found: label, help: 'Remove advice wording.' });
  if (body.trim().length < 40) findings.push({ kind: 'length', found: `${body.trim().length} characters`, help: 'Write at least a couple of sentences about which evidence matters.' });
  if (body.length > 6000) findings.push({ kind: 'length', found: `${body.length} characters`, help: 'Keep a guide under 6,000 characters.' });
  return findings;
}
