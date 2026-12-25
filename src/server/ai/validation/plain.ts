import { sentencesOf } from './sentences.ts';

/**
 * A ratio as a beginner is told it: "of every ₹100 of sales, ₹11 was profit" is a net margin of 11%, and "owes 14 paise for
 * each rupee of its own money" is a debt to equity of 0.14. Such a sentence is rewritten with the name of the measure and
 * its figure, and then takes every check that any other sentence takes: value, company, year, direction and words.
 *
 * It is made of three parts: what is shared out (the base), how much of it, and what that part is. Only when all three are
 * clear is it rewritten. Anything else stays as written, and is then refused like before.
 */
const NUM = '(\\d+(?:\\.\\d+)?)(?![\\d,]*\\d)', SIGN = '(?:₹|\\brs\\.?|\\$)\\s?', BIG = '(?!\\s*(?:lakh|lac|crore|cr\\b|million|mn\\b|billion|bn\\b|thousand|trillion))';
const WHOLE = `(?:(?:every|each|per|a|one)\\s+)?(?:${SIGN}${NUM}${BIG}(?!\\s*%)|(\\d+)\\s+(?:rupees|dollars))|(?:every|each|per|a|one)\\s+(?:rupee|dollar)\\b`;
const LINK = '(?:out\\s+of|of|on|for|from|in|per)', WHOSE = "((?:\\p{Lu}[\\p{L}\\p{N}.&]*\\s+){0,3}\\p{Lu}[\\p{L}\\p{N}.&]*['’]s?\\s+)?";
/** "₹100 that Betasoft earned in sales". */
const TAKEN = "((?:[\\p{L}\\p{N}.&’']+\\s+){1,3}?)(?:earn(?:s|ed)|made|makes|took|takes)\\s+(?:in\\s+)?(?:in|from|as)\\s+";
const OWN = '(?:(?:its|the|their|total|all)\\s+)*';
type Key = 'net margin' | 'operating margin' | 'gross margin' | 'ROCE' | 'ROE' | 'debt to equity' | 'gross bad loans';
interface Part { pattern: RegExp; is: Key | 'other'; /** Money going out: the figure is below zero. */ loss?: boolean }
const re = (source: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, 'giu');
const LEFT = '(?:(?:left|ended\\s+up|remained|kept)\\s+)?(?:as\\s+|of\\s+)?', AFTER = '(?:profits?\\s+)?after\\s+(?:paying\\s+)?(?:for\\s+)?', PROFITABLE = '(?!\\s+(?:sharing|growth|before))';
const RUNNING = '(?:(?:its|the|all|other|normal)\\s+)*(?:running|operating|day-to-day)\\s+(?:costs?|expenses|bills)';
const EVERYTHING = '(?:its\\s+|the\\s+)?(?:all|every|everything)(?:\\s+(?:of\\s+)?(?:its|the|other)?\\s*(?:costs?|expenses|bills)(?:\\s+(?:and|including)\\s+(?:tax(?:es)?|interest))*)?';

const BASES: { noun: string; parts: Part[]; /** The word on its own, when no other part says more. */ plain?: Part; ratio?: boolean }[] = [
  { noun: '(?:sales|revenues?|turnover)(?:\\s+(?:it|they)\\s+made)?',
    parts: [
      { pattern: re('before\\s+tax(?:es)?'), is: 'other' },
      { pattern: re(`${LEFT}(?:operating\\s+profits?|${AFTER}${RUNNING}|profits?\\s+before\\s+interest\\s+and\\s+tax)`), is: 'operating margin' },
      { pattern: re(`${LEFT}(?:gross\\s+profits?|${AFTER}(?:its\\s+|the\\s+)?(?:direct\\s+costs?|costs?\\s+of\\s+goods(?:\\s+sold)?))`), is: 'gross margin' },
      { pattern: re(`${LEFT}(?:net\\s+profits?|${AFTER}(?:${EVERYTHING}|tax(?:es)?))`), is: 'net margin' },
      { pattern: re('los(?:t|es?|ing)|(?:as\\s+)?(?:a\\s+)?(?:net\\s+)?loss(?:es)?'), is: 'net margin', loss: true },
    ], plain: { pattern: re(`${LEFT}profits?${PROFITABLE}`), is: 'net margin' } },
  { noun: "(?:own\\s+money|(?:own\\s+)?equity|(?:shareholders|owners)['’]?\\s+(?:money|equity|funds|capital))", ratio: true,
    parts: [
      { pattern: re('(?:(?:has|have|had)\\s+)?(?:ow(?:es?|ed|ing)|borrow(?:s|ed|ing)?|borrowings?|debts?)'), is: 'debt to equity' },
      { pattern: re('earn(?:s|ed|ing)?|(?:ma(?:de|kes?)\\s+)?(?:a\\s+|as\\s+|of\\s+)?(?:net\\s+)?profits?'), is: 'ROE' },
    ] },
  { noun: '(?:capital(?:\\s+employed)?|money\\s+(?:put|invested|tied\\s+up)\\s+in(?:to)?\\s+(?:the|its)\\s+business)(?:\\s+(?:it|they)\\s+use[sd]?)?',
    parts: [{ pattern: re('net\\s+profits?|after\\s+tax'), is: 'other' }, { pattern: re('(?:earn(?:s|ed|ing)?|ma(?:de|kes?)|br(?:ought|ings?)(?:\\s+in)?|return(?:s|ed)?)(?:\\s+back)?|(?:as\\s+|of\\s+|an?\\s+)?(?:operating\\s+)?profits?'), is: 'ROCE' }] },
  { noun: '(?:(?:(?:it|they|the\\s+bank)\\s+)?(?:(?:has|have|had)\\s+)?lent(?:\\s+out)?|loans?(?:\\s+(?:given|made))?)',
    parts: [{ pattern: re('after\\s+provisions?|written\\s+off|net'), is: 'other' }, { pattern: re("(?:(?:was|were|is|are)\\s+)?(?:(?:an?\\s+)?(?:gross\\s+)?bad\\s+loans?|bad|not\\s+(?:being\\s+)?(?:re)?paid(?:\\s+back)?)|(?:(?:has|have|had)\\s+)?(?:gone|went|turned)\\s+bad"), is: 'gross bad loans' }] },
];
const DENIED = /\b(?:not|never|no|without|neither|nor)\b|n['’]t\b/i;
const cut = (text: string, at: number, length: number, put = '') => `${text.slice(0, at)}${put} ${text.slice(at + length)}`;

function rewrite(sentence: string): string {
  const found = BASES.flatMap((base) => [...sentence.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:${LINK}\\s+)?(${WHOLE})\\s+(?:(?:of|in|that)\\s+)?${WHOSE}(?:${TAKEN})?${OWN}${base.noun}|(?:of|on)\\s+${WHOSE}${OWN}${base.noun})(?![\\p{L}\\p{N}])\\s*,?`, 'giu'))].map((m) => ({ base, m })));
  if (found.length !== 1) return sentence;
  const [{ base, m }] = found, whole = m[1] === undefined ? null : Number(m[2] ?? m[3] ?? 1), inPaise = m[1] !== undefined && m[2] === undefined && m[3] === undefined;
  if (whole === 0) return sentence;
  let rest = cut(sentence, m.index, m[0].length, [m[4], m[5], m[6]].filter(Boolean).join(' '));
  // What the part is. Two different answers, or none, and we do not know which measure is meant.
  const is = new Set<Key | 'other'>();
  let loss = false;
  const take = ({ pattern, is: key, loss: out }: Part) => { const hit = rest.match(pattern); if (!hit) return; is.add(key); loss ||= out ?? false; rest = rest.replace(pattern, ' '); };
  base.parts.forEach(take);
  if (base.plain) { const own = [...is]; if (!own.length) take(base.plain); else if (!loss) rest = rest.replace(base.plain.pattern, ' '); }
  const [key] = is;
  if (is.size !== 1 || key === 'other' || DENIED.test(rest)) return sentence;
  // How much. A share in percent needs no "of every ₹100"; rupees do.
  let first = true, wrong = false;
  rest = rest.replace(new RegExp(`(?<![\\p{L}\\p{N}.,])(?:${NUM}\\s?(?:%|per\\s?cent\\b)|${NUM}\\s+(paise|paisa|cents?)\\b|${SIGN}${NUM}${BIG}|${NUM}\\s+(?:rupees|dollars)\\b)`, 'giu'), (all, percent?: string, small?: string, _unit?: string, money?: string, words?: string) => {
    const share = percent !== undefined ? Number(percent) / 100 : whole === null ? NaN : small !== undefined ? Number(small) / 100 / whole : Number(money ?? words) / whole;
    if (!Number.isFinite(share)) { wrong = true; return all; }
    const value = Number((base.ratio && key === 'debt to equity' ? share : share * 100).toPrecision(10));
    const said = `${loss ? '-' : ''}${value}${base.ratio && key === 'debt to equity' ? '' : '%'}`;
    const named = first ? `${key} ${said}` : said;
    first = false;
    return named;
  });
  return first || wrong || (inPaise && /(?<![\p{L}\p{N}])[₹$]\s?\d/u.test(rest)) ? sentence : rest.replace(/\s+/g, ' ').trim();
}

/** The text with each such sentence in the words of the accounts. All other sentences are left exactly as they are. */
export const readPlainly = (text: string): string => sentencesOf(text).reduce((all, s) => { const plain = rewrite(s); return plain === s ? all : all.replace(s, () => plain); }, text);
