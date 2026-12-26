import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { ENOUGH, sharedYear, type ChangeYears } from '../../finance/change.ts';
import { yearsIn } from '../validation/comparison.ts';
import { findTerms } from '../validation/terms.ts';
import { UP_WORDS, DOWN_WORDS, BETTER_WORDS, WORSE_WORDS } from '../validation/direction.ts';

/** "Which improved the most since 2022?" asks how far each one moved, and not where it stands. */
const alt = (...w: string[]) => w.join('|');
const BETTER = alt(BETTER_WORDS, 'cleaned\\s+up', 'turn(?:ed)?\\s*around', 'sudh[a]?r\\w*'), WORSE = alt(WORSE_WORDS, 'kharab\\s+hu\\w*', 'bigad\\w*|bigd\\w*');
const UP = alt(UP_WORDS, 'g(?:one|oing|oes|o)\\s+up', 'went\\s+up', 'badh\\w*|badha\\w*'), DOWN = alt(DOWN_WORDS, 'c[ao]me\\s+down', 'g(?:one|oing|oes|o)\\s+down', 'went\\s+down', 'ghat[aei]\\w*|kam\\s+(?:hu|ki)\\w*');
const has = (words: string) => new RegExp(`\\b(?:${words})\\b`, 'i');
const TESTS = [['better', has(BETTER)], ['worse', has(WORSE)], ['down', has(DOWN)], ['up', has(UP)], ['any', has('chang\\w*|mov(?:e[ds]?|ement|ing)|badla\\w*')]] as const;
const COUNT: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5 };
const YEARS_AGO = new RegExp(`\\b(\\d{1,2}|${Object.keys(COUNT).join('|')})\\s*-?\\s*(?:years?|yrs?|saal|sal)\\b`, 'i');
const LAST_YEAR = /\b(?:last|previous|past|prior|pichh?l[ea])\s+(?:year|saal|sal)\b|\byear[\s-]on[\s-]year\b|\byoy\b|\b(?:this|in\s+(?:a|one))\s+year\b/i;

export interface AskedChange { way: (typeof TESTS)[number][0]; from: number | null; to: number | null; years: number | null }
/** Null when the question does not ask how something moved. */
export function askedChange(question: string): AskedChange | null {
  // "Net non-performing advances" is a measure, and nothing in it advanced.
  const rest = findTerms(question).reduceRight((s, t) => `${s.slice(0, t.start)}_${s.slice(t.end)}`, question);
  const way = TESTS.find(([, p]) => p.test(rest))?.[0];
  if (!way) return null;
  const named = [...new Set(yearsIn(question))].sort(), n = YEARS_AGO.exec(question.replace(/\b(?:twenty|thirty|forty|fifty)[\s-]\w+\s+years?\b|\b\w+\s+years?(?=\s+(?:in\s+(?:bank|the\s+(?:bank|industry|trade))|of\s+(?:my|service|experience|work)))/gi, ' '));
  return { way, from: named[0] ?? null, to: named.length > 1 ? named.at(-1)! : null, years: named.length ? null : n ? COUNT[n[1].toLowerCase()] ?? Number(n[1]) : LAST_YEAR.test(question) ? 1 : null };
}

/** Said of the year itself: "since 2022", "2022 onwards". "After reading the reports" is not. */
const ONWARDS = /\b(?:since|after)\s+(?:(?:the\s+)?(?:year|end\s+of|march|fy)\s*'?)*(?:20)?\d\d\b|\b(?:20)?\d\d\s*(?:onwards?|se\s+(?:ab|aaj))\b/i;
/** The year a question about standing names: "in 2022", or the later end of two. "Since 2022" goes on to today, so it names none. */
export function askedYear(question: string): number | null {
  const named = yearsIn(question);
  return !named.length || (new Set(named).size === 1 && ONWARDS.test(question)) ? null : Math.max(...named);
}

/** Which years to count between: those asked for, or the nearest that at least three of them have. `held` has one entry for each figure. */
export function changeYears(asked: AskedChange, held: readonly number[]): ChangeYears | null {
  const count = Map.groupBy(held, (y) => y), usable = [...count].filter(([, all]) => all.length >= ENOUGH).map(([y]) => y).sort((a, b) => a - b);
  if (usable.length < 2) return null;
  const newest = sharedYear(held)!;
  // An end that was asked for is kept, or is the nearest before it. It is never stretched to the newest year.
  const { to: end } = asked, to = end === null || end >= newest ? newest : usable.includes(end) ? end : usable.filter((y) => y < end && y > (asked.from ?? 0)).at(-1) ?? usable.find((y) => y > end)!;
  const wanted = asked.from !== null && asked.from < to ? asked.from : asked.years !== null ? to - asked.years : asked.from !== null ? to - 1 : usable[0];
  const from = usable.includes(wanted) ? wanted : usable.find((y) => y > wanted && y < to) ?? usable.filter((y) => y < to).at(-1);
  return from === undefined ? null : { from, to };
}

/** The end of the order that was asked about: "fell the most", or "improved the most" for the measure in question. */
export const wantsFall = (way: AskedChange['way'], key: string): boolean => way === 'down' || (way !== 'up' && (METRIC_BY_KEY.get(key)?.higherIsBetter === false) !== (way === 'worse'));
/** A change of a percentage is told in percentage points. Amounts and multiples have no such measure. */
export const canChange = (key: string): boolean => METRIC_BY_KEY.get(key)?.unit === 'percent';
