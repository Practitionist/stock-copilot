import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import type { CompanySpot } from './comparison.ts';
import { yearsIn } from './comparison.ts';
import type { Fact } from './factsheet.ts';
import { findTerms, GROWTH_KEYS, shareKey, type Term } from './terms.ts';

/**
 * Which way a figure moved. "Improved to 15.92%" is wrong when the year before was 16.63%, whether or not that year is
 * cited, so every word that says something moved is compared with the figures of the run. All forms of a word count:
 * "it rose", "it raised its ROCE", "a rise in ROCE", "rising".
 */
const alt = (...forms: string[]) => forms.join('|');
/** In every form, with an optional "up" or "down" after it that adds nothing. */
export const UP_WORDS = alt('r(?:ise[sn]?|ose|ising)', 'rais(?:e[ds]?|ing)', 'gr(?:ew|own?|ows|owing)', 'increas(?:e[ds]?|ing(?:ly)?)', 'lift(?:s|ed|ing)?', 'boost(?:s|ed|ing)?', 'climb(?:s|ed|ing)?', 'jump(?:s|ed|ing)?', 'surg(?:e[ds]?|ing)', 'soar(?:s|ed|ing)?', 'gain(?:s|ed|ing)?', 'expan(?:d(?:s|ed|ing)?|sion)', 'widen(?:s|ed|ing)?', 'advanc(?:e[ds]?|ing)', 'recover(?:s|ed|ing|y)?', 'rebound(?:s|ed|ing)?', 'bounc(?:e[ds]?|ing)\\s+back', 'spik(?:e[ds]?|ing)', 'swell(?:s|ed|ing)?', 'swollen', 'upwards?', 'accelerat(?:e[ds]?|ing|ion)', 'multipl(?:ied|ies|ying)', 'uptick', 'upturn', 'exceed(?:s|ed|ing)?', 'surpass(?:es|ed|ing)?', 'top(?:s|ped|ping)', 'outstrip\\w*', 'rall(?:y|ied|ies|ying)', 'explod(?:e[ds]?|ing)', 'balloon(?:s|ed|ing)?', 'sky-?rocket(?:s|ed|ing)?', 'mushroom(?:s|ed|ing)?');
export const DOWN_WORDS = alt('f(?:all(?:s|en|ing)?|ell)', 'declin(?:e[ds]?|ing)', 'decreas(?:e[ds]?|ing)', 'drop(?:s|ped|ping)?', 'dip(?:s|ped|ping)?', 'slip(?:s|ped|ping)?', 'sl(?:id|ides?|iding)', 'shr(?:ank|unk|inks?|inking)', 'narrow(?:s|ed|ing)?', 'contract(?:ed|ing)', 'eas(?:e[ds]|ing)', 'reduc(?:e[ds]?|ing|tion)', 'lower(?:ed|s|ing)', 'cut(?:s|ting)?', 'trim(?:s|med|ming)?', 'halved', 's(?:ank|unk|inks?|inking)', 'soften(?:s|ed|ing)?', 'tumbl(?:e[ds]?|ing)', 'slump(?:s|ed|ing)?', 'plung(?:e[ds]?|ing)', 'retreat(?:s|ed|ing)?', 'erod(?:e[ds]?|ing)', 'cool(?:s|ed|ing)?', 'downwards?', 'decelerat(?:e[ds]?|ing|ion)', 'downturn', 'fad(?:e[ds]?|ing)', 'los(?:t|ing)\\s+ground', 'trail(?:s|ed|ing)', 'lagg(?:ed|ing)', 'plummet(?:s|ed|ing)?', 'crash(?:es|ed|ing)?', 'nosediv(?:e[ds]?|ing)', 'crater(?:s|ed|ing)?');
/** Words for a move that nobody would call small. */
const STEEP = /\b(?:explod|balloon|sky-?rocket|mushroom|soar|surg|plung|plummet|crash|nosediv|crater|tumbl)\w*/i;
const STEEP_SHARE = 0.1;
/** Whether these mean up depends on the measure: fewer bad loans are an improvement. */
export const BETTER_WORDS = alt('improv(?:e[ds]?|ing|ements?)', 'better(?:ed|ing)', 'enhanc(?:e[ds]?|ing|ement)', 'strengthen(?:s|ed|ing)?', '(?:got|gets?|getting|gotten|turned|became|becoming)\\s+(?:\\w+\\s+)?(?:better|stronger|healthier)', 'turned\\s+(?:around|the\\s+corner)', 'turnaround');
export const WORSE_WORDS = alt('worsen(?:s|ed|ing)?', 'deteriorat(?:e[ds]?|ing|ion)', 'weaken(?:s|ed|ing)?', '(?:got|gets?|getting|gotten|turned|became|becoming)\\s+(?:\\w+\\s+)?(?:worse|weaker)');
/** "Went up to 15%" is a movement. "Up to 15%" is a limit. */
const WENT_UP = '(?:went|gone|goes|going|mov\\w+|edg\\w+|inch\\w+|tick\\w+|crept|creep\\w*|pick\\w*|push\\w*|shot|head\\w*|stepp\\w*|nudg\\w*|trend\\w*|brought|taken|(?!ma)\\w+ed)\\s+(?:\\w+\\s+)?up';
/** "Up" and "down" beside a verb that has no direction. Not "made up", "set up" or "up to 5%". */
const UP_PARTICLE = '(?<!\\b(?:ma(?:de|kes?|king)|sets?|setting|ends?|ended|adds?|added|ties|tied|backs?|backed|builds?|built|uses?|used|sums?|opens?|opened|takes?|took|looks?|looked|gives?|gave|gone|keeps?|kept|follows?|followed)\\s+)up(?!\\s+to\\b|\\s*-?\\s*front)';
const DOWN_PARTICLE = 'down(?!\\s+(?:to\\s+earth|payment))';
/** Adjectives. A verb in the same clause counts for more: "improved its once lower ROCE". */
const SOFT_UP = 'higher|bigger|larger', SOFT_DOWN = 'lower|smaller', SOFT_BETTER = 'better|stronger|healthier', SOFT_WORSE = 'worse|weaker|poorer';
const FLAT = /\b(?:unchanged|flat|(?:held|stayed|remained|was|is|stands?|stood)\s+(?:\w+\s+)?(?:steady|stable|constant|level|the\s+same)|did\s+not\s+(?:change|move)|didn['’]t\s+(?:change|move))\b/i;

type Sense = 'up' | 'down' | 'better' | 'worse';
interface Hit { sense: Sense; soft: boolean; at: number; denied: boolean }
const WORDS = new RegExp(`\\b(?:(?<up>${UP_WORDS}|${WENT_UP}|${UP_PARTICLE})|(?<down>${DOWN_WORDS}|${DOWN_PARTICLE})|(?<better>${BETTER_WORDS})|(?<worse>${WORSE_WORDS})|(?<sup>${SOFT_UP})|(?<sdown>${SOFT_DOWN})|(?<sbetter>${SOFT_BETTER})|(?<sworse>${SOFT_WORSE}))\\b`, 'gi');
const DENIED = /(?:\b(?:not|never|nor|no\s+longer|hardly|without(?:\s+an?)?|no|avoided(?:\s+an?)?)|n['’]t)\s+(?:(?:been|be|have|really|yet|sign\s+of|signs\s+of)\s+){0,2}$/i;
const SENSE: Record<string, [Sense, boolean]> = { up: ['up', false], down: ['down', false], better: ['better', false], worse: ['worse', false], sup: ['up', true], sdown: ['down', true], sbetter: ['better', true], sworse: ['worse', true] };
function hitsIn(text: string): Hit[] {
  return [...text.matchAll(WORDS)].map((m) => { const [sense, soft] = SENSE[Object.entries(m.groups!).find(([, v]) => v !== undefined)![0]]; return { sense, soft, at: m.index, denied: DENIED.test(text.slice(0, m.index)) }; });
}

/** One word that says something went up or down. */
export const saysMovement = (word: string): boolean => MOVES.test(word);
const MOVES = new RegExp(`^(?:${UP_WORDS}|${DOWN_WORDS})$`, 'i');

/** Parts that can each say something of their own. "ROCE and margin rose" stays one part: its first half says nothing yet. */
const BREAK = /[;,:](?=\s|$)|\s[-–—]\s|—|\b(?:and|while|whereas|but|although|though|even\s+as|yet|as)\b/gi;
function partsOf(sentence: string, terms: readonly Term[]): { start: number; end: number }[] {
  const cuts = [...sentence.matchAll(BREAK)].filter((m) => !terms.some((t) => m.index >= t.start && m.index < t.end));
  const parts: { start: number; end: number }[] = [];
  let start = 0;
  for (const m of cuts) {
    const words = sentence.slice(start, m.index);
    const turn = /while|whereas|but|although|though|yet|;/i.test(m[0]);
    // Nothing said yet, or a list goes on after it: "improved both its ROCE | and margin".
    const next = sentence.slice(m.index + m[0].length).split(BREAK)[0];
    if (!turn && ((!hitsIn(words).length && !/\d/.test(words)) || (!hitsIn(next).length && !FLAT.test(next) && !/\d/.test(next)))) continue;
    parts.push({ start, end: m.index });
    start = m.index + m[0].length;
  }
  return [...parts, { start, end: sentence.length }];
}

const yearOf = (f: Fact) => Number(f.periodEnd?.slice(0, 4));
const byNewest = (a: Fact, b: Fact) => (b.periodEnd ?? '').localeCompare(a.periodEnd ?? '');
const holds = (text: string, f: Fact) => (text.replace(/(\d),(?=\d)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).some((n) => f.value !== null && [1, 1e5, 1e7, 1e9, 1e12].some((s) => Math.abs(Number(n) - Math.abs(f.value!) / s) < 0.0051));

export interface DirectionSources { facts: readonly Fact[]; passages?: readonly string[]; /** Every fact of the run. */ allFacts: readonly Fact[]; companiesIn?: (text: string) => CompanySpot[] }
/** What is wrong with the movement a sentence claims, or null. `carried` are the measures of the sentence before, for "It improved". */
export function directionProblem(sentence: string, src: DirectionSources, carried: readonly Term[] = []): string | null {
  const terms = findTerms(sentence).filter((t) => !/^earned$/i.test(t.text));
  const today = sentence.replace(OLDER, ' '), years = [...new Set(yearsIn(today))];
  const usable = src.facts.filter((f) => f.value !== null && !f.derived && f.metricKeys?.length === 1);
  const named = src.companiesIn?.(sentence) ?? [];
  for (const part of partsOf(sentence, terms)) {
    const text = sentence.slice(part.start, part.end);
    // "More profit", "less cash": only right before the measure, and only about that one.
    const amounts = [...text.matchAll(/\b(more|less)\s+(?:\w+\s+)?/gi)].flatMap((m) => { const term = terms.find((t) => [m[0].length, m[1].length + 1].includes(t.start - part.start - m.index)); return term ? [{ term, hit: { sense: /more/i.test(m[1]) ? 'up' : 'down', soft: true, at: m.index, denied: false } satisfies Hit }] : []; });
    const moves = hitsIn(text), strong = moves.filter((h) => !h.soft), hits = strong.length ? strong : moves.length ? moves : amounts.map((a) => a.hit);
    const flat = FLAT.test(text);
    if (!hits.length && !flat) continue;
    const inside = !moves.length && amounts.length ? amounts.map((a) => a.term) : terms.filter((t) => t.start >= part.start && t.end <= part.end);
    // The measure may be left out: "it improved to 15.92%". Then it is the one before, or the one whose figure is given.
    const own = inside.length ? inside : terms.length ? terms.filter((t) => t.end <= part.start).slice(-1) : carried;
    const companies = named.filter((c) => c.start >= part.start && c.end <= part.end);
    const ids = new Set((companies.length ? companies : named.filter((c) => c.end <= part.start).slice(-1)).map((c) => c.id));
    const theirs = (f: Fact) => !ids.size || !f.company || ids.has(f.company.id), mine = usable.filter(theirs);
    // All we cite of it may be that we have no figure.
    const empty = src.passages?.length ? undefined : own.find((t) => { const all = src.facts.filter((f) => theirs(f) && f.metricKeys?.length === 1 && t.keys.has(f.metricKeys[0])); return all.length > 0 && all.every((f) => f.value === null); });
    if (empty) return `says "${empty.text}" moved, but the cited source has no figure of it`;
    const groups = own.length ? own.map((t) => ({ what: t.text, growth: /growth|cagr/i.test(t.text), facts: mine.filter((f) => t.keys.has(f.metricKeys![0])) }))
      : [{ what: 'it', growth: false, facts: new Set(mine.map((f) => f.metricKeys![0])).size === 1 ? mine : mine.filter((f) => holds(text, f)) }];
    for (const g of groups) {
      // Beside figures of two companies and no name, the one whose figure is written is meant.
      const given = new Set(g.facts.filter((f) => holds(text, f)).map((f) => f.company?.id));
      const about = [...(given.size ? given : new Set(g.facts.map((f) => f.company?.id)))];
      const found = about.map((company) => moved(text, today, years.length === 1 ? years[0] : null, { ...g, facts: g.facts.filter((f) => f.company?.id === company) }, hits, flat, src.allFacts));
      const why = found.find((w) => w !== null && w !== alone(g.what)) ?? (found.every((w) => w === alone(g.what)) ? found[0] : null);
      if (why) return why;
    }
  }
  return null;
}

/** The figure something is compared with, and its year: "down from 23.1%", "lower than the 3.61% of FY25". Not what the sentence says of now. */
const OLDER = /\b(?:from|than|against|versus|vs\.?|compared\s+(?:with|to))\s+(?:the\s+|about\s+)*[₹$]?\s?\d[\d,.]*\d?\s*(?:%|(?:lakh\s+)?crore\b|lakh\b|billion\b|million\b|days\b)?(?:\s+(?:in|of|for)\s+(?:the\s+year\s+to\s+march\s+)?(?:fy\s?'?)?(?:20)?\d\d\b)?/gi;
const alone = (what: string) => `says "${what}" moved, but there is no earlier figure to compare with`;
const FROM = /\b(?:since|from|between)\s+(?:the\s+year\s+to\s+march\s+)?(?:fy\s?'?)?(20\d\d|\d\d)\b(?!\s*%|[.,]\d)/i;
/** `sentence` is the part that speaks of this move, `whole` the sentence without what it compares with. `year` is the only one the whole sentence names, as in "In FY2024, ROCE rose". */
function moved(sentence: string, whole: string, year: number | null, { what, growth, facts }: { what: string; growth: boolean; facts: readonly Fact[] }, hits: readonly Hit[], flat: boolean, all: readonly Fact[]): string | null {
  // "Sales grew in FY2025" beside the growth of FY2026 is about another year.
  const rates = growth ? [] : facts.filter((f) => GROWTH_KEYS.has(f.metricKeys![0])), rate = (year !== null && rates.find((f) => yearOf(f) === year)) || rates[0];
  const levels = facts.filter((f) => growth || !GROWTH_KEYS.has(f.metricKeys![0])).sort(byNewest);
  if (!levels.length && !rate) return null;
  if (!levels.length && year !== null && yearOf(rate) !== year) return alone(what);
  const denied = hits.length > 0 && hits.every((h) => h.denied);
  const said = hits.filter((h) => h.denied === denied);
  const higherIsBetter = METRIC_BY_KEY.get((levels[0] ?? rate).metricKeys![0])?.higherIsBetter ?? null;
  const signs = new Set(said.map((h) => (h.sense === 'up' ? 1 : h.sense === 'down' ? -1 : higherIsBetter === null ? 0 : (h.sense === 'better') === higherIsBetter ? 1 : -1)));
  if (signs.has(0)) return `says "${what}" got better or worse, but neither direction is better for it. Say that it rose or fell`;
  // "It fell, then rose" is about more than two years. The words before it have to carry that.
  if (signs.size > 1) return null;
  const [sign] = signs as Set<1 | -1>, way = sign === 1 ? 'up' : 'down';
  const steep = !denied && STEEP.test(sentence), slight = `says "${what}" moved sharply, but it moved by less than a tenth`;
  if (rate && steep && !levels.length && Math.sign(rate.value!) === sign && Math.abs(rate.value!) < 100 * STEEP_SHARE) return slight;
  if (rate && sign && !levels.length) return denied || rate.value === 0 || Math.sign(rate.value!) === sign ? null : `says "${what}" went ${way}, but the cited growth figure says the opposite`;
  if (!levels.length) return null;
  // "Since FY2022" and "from FY2022 to FY2025" name the year to compare with.
  const start = FROM.exec(sentence)?.[1], from = start === undefined ? null : Number(start) + (start.length === 2 ? 2000 : 0);
  const current = sentence.replace(OLDER, ' '), own = yearsIn(current).filter((y) => y !== from), years = own.length || year === null || year === from ? own : [year];
  const now = levels.find((f) => holds(current, f)) ?? levels.find((f) => own.length === 1 && yearOf(f) === own[0]) ?? levels.find((f) => holds(whole, f)) ?? levels.find((f) => years.length === 1 && yearOf(f) === years[0]) ?? levels[0];
  const earlier = all.filter((o) => o.value !== null && o.periodType === now.periodType && o.company?.id === now.company?.id && !o.derived && shareKey(new Set(o.metricKeys), new Set(now.metricKeys)) && (o.periodEnd ?? '') < (now.periodEnd ?? '')).sort(byNewest);
  const before = from !== null && from < yearOf(now) ? earlier.find((o) => yearOf(o) === from) : earlier[0];
  if (!before) return alone(what);
  const change = now.value! - before.value!;
  if (!sign) return flat && Math.abs(change) > 0.05 * Math.abs(before.value!) ? `says "${what}" did not change, but the figures do` : null;
  if (denied) return Math.sign(change) === sign ? `says "${what}" did not go ${way}, but the figures say it did` : null;
  if (steep && Math.sign(change) === sign && Math.abs(change) < STEEP_SHARE * Math.abs(before.value!)) return slight;
  return Math.sign(change) === sign ? null : `says "${what}" went ${way}, but the figures do not`;
}
