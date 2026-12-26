import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { pointsBetween, sharedYear } from '../../finance/change.ts';
import { yearsIn, type CompanySpot } from './comparison.ts';
import { BETTER_WORDS, DOWN_WORDS, saysMovement, UP_WORDS, WORSE_WORDS } from './direction.ts';
import type { Fact } from './factsheet.ts';
import { AMONG, countable, LABEL, NOT, NTH, NUMBER, ORDINAL, PLACE, PLAIN, shown, SIZE } from './ranking.ts';
import { findTerms } from './terms.ts';

/**
 * "Which bank improved its net NPA the most since 2022?" The change of each company between the same two years, in
 * percentage points and never as a per cent of a per cent, worked out here from the figures this run has looked up. A
 * sentence that gives a company a place by how far it moved is read whole and tested against the same list.
 */
export const pairOf = (from: Fact, to: Fact) => `${from.id} ${to.id}`;
export interface Change { company: NonNullable<Fact['company']>; from: Fact; to: Fact; points: number }
const yearOf = (f: Fact) => Number(f.periodEnd!.slice(0, 4));
const lowIsGood = (key: string) => METRIC_BY_KEY.get(key)?.higherIsBetter === false;

/** From the biggest fall to the biggest rise. Only companies with a figure for both years are in it. */
export function changesOf(facts: readonly Fact[], key: string, from: number, to: number): Change[] {
  const mine = facts.filter((f) => countable(f) && f.metricKeys![0] === key && f.unit === 'percent');
  return [...Map.groupBy(mine, (f) => f.company!.id).values()].flatMap((own) => {
    const a = own.find((f) => yearOf(f) === from), b = own.find((f) => yearOf(f) === to);
    return a && b ? [{ company: a.company!, from: a, to: b, points: pointsBetween(a.value!, b.value!).points }] : [];
  }).sort((a, b) => a.points - b.points || a.company.name.localeCompare(b.company.name));
}
/** 1 for the one that moved furthest this way. Null when it did not move this way. */
const placeOf = (c: Change, all: readonly Change[], down: boolean) => ((down ? c.points < 0 : c.points > 0) ? 1 + all.filter((o) => (down ? o.points < c.points : o.points > c.points)).length : null);
const tied = (c: Change, all: readonly Change[]) => all.some((o) => o !== c && o.points === c.points);

const size = (points: number) => `${Math.abs(points).toFixed(2).replace(/0$/, '').replace(/\.0$/, '')} percentage points`;
const kindOf = (all: readonly Change[]) => (all.every((c) => /\bbank\b/i.test(c.company.name)) ? 'banks' : 'companies');
const spell = (n: number) => SIZE[n] ?? String(n);
export interface Told { text: string; citationIds: string[] }
/** The measure inside a sentence: "net interest margin", "CASA ratio". */
export const labelOf = (key: string) => LABEL[key] ?? METRIC_BY_KEY.get(key)!.label.replace(/\s*\([^)]*\)/g, '').replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase());
const during = (from: number, to: number, newest: boolean) => (newest ? `since ${from}` : `between ${from} and ${to}`);

/** One company's change, with its place when it has one that is easy to say. */
export function changeInWords(c: Change, all: readonly Change[], nameOf: (id: string) => string, newest: boolean): Told {
  const key = c.from.metricKeys![0], who = `${nameOf(c.company.id)}’s ${labelOf(key)}`, when = during(yearOf(c.from), yearOf(c.to), newest), ends = `from ${shown(c.from)} to ${shown(c.to)}`, citationIds = [c.from.id, c.to.id];
  if (!c.points) return { text: `${who} did not change ${when}: it was ${shown(c.from)} in both years.`, citationIds };
  const down = c.points < 0, place = placeOf(c, all, down)!, nth = tied(c, all) || place > 3 ? undefined : NTH[place];
  return { text: `${who} ${down ? 'fell' : 'rose'}${nth === undefined || !SIZE[all.length] ? '' : ` the ${nth}most of the ${spell(all.length)} ${kindOf(all)}`} ${when}, by ${size(c.points)}, ${ends}${newest ? ` in ${yearOf(c.to)}` : ''}.`, citationIds };
}

/** The answer to "which moved the most", also when it is two of them, or nobody. */
export function furthest(all: readonly Change[], down: boolean, nameOf: (id: string) => string, newest: boolean): Told | null {
  if (all.length < 3) return null;
  const first = all.filter((c) => placeOf(c, all, down) === 1), key = all[0].from.metricKeys![0], when = during(yearOf(all[0].from), yearOf(all[0].to), newest);
  if (first.length === 1) return changeInWords(first[0], all, nameOf, newest);
  if (!first.length) return { text: `None of the ${spell(all.length)} ${kindOf(all)} had a ${down ? 'fall' : 'rise'} in ${labelOf(key)} ${when}.`, citationIds: all.flatMap((c) => [c.from.id, c.to.id]) };
  const names = first.map((c) => nameOf(c.company.id));
  return { text: `${names.slice(0, -1).join(', ')} and ${names.at(-1)} shared the biggest ${down ? 'fall' : 'rise'} in ${labelOf(key)} of the ${spell(all.length)} ${kindOf(all)} ${when}, ${size(first[0].points)} each${newest ? `, to ${yearOf(all[0].to)}` : ''}.`, citationIds: first.flatMap((c) => [c.from.id, c.to.id]) };
}

/** Everything about one measure for the model: the order, and sentences it may use as they are. */
export function changeLines(all: readonly Change[], nameOf: (id: string) => string, newest: boolean, without: readonly string[]): string[] {
  if (all.length < 3) return [];
  const key = all[0].from.metricKeys![0], good = lowIsGood(key) ? all : [...all].reverse();
  return [
    `${key}, ${yearOf(all[0].from)} to ${yearOf(all[0].to)}, ${all.length} compared, most improved first (a ${lowIsGood(key) ? 'fall' : 'rise'} is an improvement):`,
    ...good.map((c, i) => { const s = changeInWords(c, all, nameOf, newest); return `${i + 1}. "${s.text}" (${s.citationIds.join(', ')})`; }),
    ...(without.length ? [`Not in it, because we lack one of the two years: ${without.join(', ')}.`] : []),
  ];
}

const MOVE = `(?:(?<up>${UP_WORDS})|(?<down>${DOWN_WORDS})|(?<better>${BETTER_WORDS})|(?<worse>${WORSE_WORDS}))`;
const NTH_OF = `(?<nth>${PLACE})[\\s-]+`;
/** "Fell the most", "the second biggest fall". */
const AFTER = new RegExp(`\\b${MOVE}\\b(?<between>[^.;]*?)\\b(?:the\\s+(?:${NTH_OF})?|(?=(?:most|least)\\s+of\\b))(?<end>most|least)\\b`, 'i'), BEFORE = new RegExp(`\\b(?:${NTH_OF})?(?<end>largest|biggest|greatest|sharpest|steepest|smallest|slightest)\\s+(?:${MOVE}|(?<any>changes?|moves?|movement))\\b`, 'i');
const MOVED = new RegExp(`^${MOVE}$`, 'i'), ENDS = /\bfrom\s+(\d[\d.]*)\s?%\s+to\s+(\d[\d.]*)\s?%/i;
const ANYONE = new RegExp(`\\b${MOVE}\\b[^.;]*\\b(?:more|less|faster|further)\\s+than\\s+(?:any|all|every)\\b`, 'i');
const OVER = new RegExp(`\\b(?:over|in|during|across)\\s+(?:the\\s+)?(?:last\\s+|past\\s+)?(${Object.keys(NUMBER).join('|')}|two|\\d{1,2})\\s+years\\b`, 'i');
const ALSO = new Set('percentage points point pp by from since between over during across last past two years each up down went gone each biggest largest rise fall change most improved'.split(' '));
const read = (s: string) => AFTER.exec(s) ?? BEFORE.exec(s);
/** Whether a sentence says who moved the most, rightly or not. */
export const saysChange = (s: string): boolean => read(s) !== null || ANYONE.test(s);

/** Null when there is no such claim, an empty string when it is true, and otherwise what is wrong. `all`: every figure of this run. */
export function changeProblem(sentence: string, cited: readonly Fact[], all: readonly Fact[], companiesIn: (text: string) => CompanySpot[]): string | null {
  if (!saysChange(sentence)) return null;
  const spots = companiesIn(sentence), named = [...new Set(spots.map((s) => s.id))], m = read(sentence), g = m?.groups;
  if (!named.length) return null;
  const problem = (why: string) => `says who moved the most in a way we cannot check (${why}). Write "<company>'s <measure> fell the most of the seven banks since <year>, by <n> percentage points", one company in a sentence`;
  if (!g || g.any) return problem('say that it fell or rose');
  if (named.length > 1) return problem('more than one company');
  if (NOT.test(sentence)) return problem('it is said with a "not"');
  if (/^(?:least|smallest|slightest)$/i.test(g.end)) return problem('the least is not worked out');
  const among = AMONG.exec(sentence);
  if (!among) return problem('it does not say among how many');
  const terms = findTerms(sentence).filter((t) => !spots.some((s) => t.start >= s.start && t.start < s.end)), keys = new Set(terms.flatMap((t) => [...t.keys]));
  if (!terms.length || keys.size !== 1) return problem(terms.length ? 'more than one measure' : 'no measure is named');
  const [key] = keys, have = all.filter((f) => countable(f) && f.metricKeys![0] === key), years = [...new Set(yearsIn(sentence))].sort();
  const newest = sharedYear(have.map(yearOf)), n = OVER.exec(sentence)?.[1].toLowerCase(), back = n ? NUMBER[n] ?? (n === 'two' ? 2 : Number(n)) : null;
  const to = years.length > 1 ? years.at(-1) : newest, from = years.length && years[0] !== to ? years[0] : back !== null && to ? to - back : undefined;
  if (!from || !to || years.length > 2) return problem('since when');
  const changes = changesOf(have, key, from, to), mine = changes.find((c) => c.company.id === named[0]);
  if (!mine) return `speaks of a change in "${terms[0].text}" since ${from}, but we do not hold both years for that company`;
  if (![mine.from, mine.to].every((f) => cited.some((x) => x.id === f.id))) return `gives a change in "${terms[0].text}" without citing both years (${mine.from.id}, ${mine.to.id})`;
  if (changes.length < 3) return problem('fewer than three have both years');
  const size = NUMBER[among[1].toLowerCase()] ?? Number(among[1]);
  if (size !== changes.length) return `says "of the ${size}", but ${changes.length} have "${terms[0].text}" for both years`;
  const down = g.down !== undefined || (g.up === undefined && lowIsGood(key) === (g.better !== undefined)), place = placeOf(mine, changes, down), said = g.nth?.toLowerCase();
  if (place === null) return `says that "${terms[0].text}" of ${mine.company.name} ${down ? 'fell' : 'rose'}, but it went from ${shown(mine.from)} to ${shown(mine.to)}`;
  if (place !== (said && said !== 'joint' ? ORDINAL[said] : 1) || tied(mine, changes) !== (said === 'joint')) return `gives ${mine.company.name} the wrong place: its change in "${terms[0].text}" is number ${place} of ${changes.length}${tied(mine, changes) ? ', shared with another' : ''}`;
  const ends = ENDS.exec(sentence);
  if (ends && (Number(ends[1]) !== parseFloat(shown(mine.from)) || Number(ends[2]) !== parseFloat(shown(mine.to)))) return `gives the wrong two ends: "${terms[0].text}" went from ${shown(mine.from)} to ${shown(mine.to)}`;
  const cut = [...spots, ...terms, { start: among.index, end: among.index + among[0].length }].sort((a, b) => b.start - a.start).reduce((s, x) => `${s.slice(0, x.start)} ${s.slice(x.end)}`, sentence);
  const rest = (cut.replace(/['’]s?\b/g, ' ').replace(/\bfy\s?\d+/gi, ' ').replace(/\d[\d.,]*\s?%?/g, ' ').toLowerCase().match(/\p{L}+/gu) ?? []).filter((w) => !PLAIN.has(w) && !ALSO.has(w) && !saysMovement(w) && !MOVED.test(w) && NUMBER[w] === undefined && ORDINAL[w] === undefined);
  return rest.length ? problem(`the words ${[...new Set(rest)].slice(0, 4).join(', ')}`) : '';
}

/** "Fell by 1.05 percentage points" is a true size when our own code worked it out, between two cited years of the measure and the company it is said of. */
export function isCitedChange(n: { value: number; claimedSign: number; index: number }, text: string, cited: readonly Fact[], ours: ReadonlySet<string> | undefined, companiesIn: (text: string) => CompanySpot[]): boolean {
  if (!ours?.size) return false;
  const start = Math.max(text.lastIndexOf('. ', n.index) + 1, 0), before = text.slice(start, n.index), end = text.indexOf('. ', n.index), sentence = text.slice(start, end < 0 ? undefined : end);
  const who = companiesIn(before).at(-1)?.id ?? null, keys = findTerms(before).at(-1)?.keys ?? null, years = yearsIn(sentence);
  const own = cited.filter((f) => countable(f) && f.unit === 'percent' && (!who || f.company!.id === who) && (!keys || keys.has(f.metricKeys![0])));
  return [...Map.groupBy(own, (f) => `${f.company!.id} ${f.metricKeys![0]}`).values()].some((fs) => fs.some((a) => fs.some((b) => {
    if (!ours.has(pairOf(a, b)) || yearOf(a) >= yearOf(b)) return false;
    // Two years are both ends. One is where it began, or where it ended when it is counted from the year before.
    const at = [yearOf(a), yearOf(b)], named = new Set(years);
    if (named.size > 1 ? !at.every((y) => named.has(y)) : named.size === 1 && !named.has(at[0]) && !(named.has(at[1]) && at[0] === at[1] - 1)) return false;
    const { points } = pointsBetween(a.value!, b.value!);
    return Math.abs(Math.abs(points) - Math.abs(n.value)) < 1e-9 && (n.claimedSign === 0 || Math.sign(points) === n.claimedSign);
  })));
}
