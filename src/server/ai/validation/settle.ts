import { shortName } from '../../../features/company/name.ts';
import type { Answer } from '../../../contracts/copilot.ts';
import { displayValue, periodLabel } from '../evidence/format.ts';
import { checkText, HEADLINE, type EvidenceIndex } from './answer.ts';
import { companyFinder } from './binding.ts';
import type { Fact } from './factsheet.ts';
import { extractNumbers, matchesFact, normaliseText } from './grounding.ts';
import { changeInWords, changesOf, saysChange } from './changes.ts';
import { clausesOf, gives, isIt, notesIn, SAYS_MISSING, saysTheSame } from './missing.ts';
import { LABEL, placeInWords, saysPlace } from './ranking.ts';
import { sentencesOf } from './sentences.ts';
import { findTerms } from './terms.ts';

/**
 * A refused sentence is often a true figure in words the checker cannot vouch for. Its figure is then said again by our own
 * code, from the cited fact. The model's words are gone and the figure comes from the database, so nothing false gets in.
 * A sentence without such a figure stays refused.
 */
const what = (f: Fact) => { const m = /:\s*(.+?),\s*(?:year|quarter) to\b/i.exec(f.label); return m ? m[1].replace(/\s*\([^)]*\)/g, '') : null; };
export const small = (label: string) => (/^\p{Lu}\p{Ll}/u.test(label) && !/^(?:Beneish|Piotroski|Altman)/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);
export const owner = (f: Fact) => { const n = shortName(f.company!); return `${n}${/s$/.test(n) && !/[’']s$/.test(n) ? '’' : /[’']s$/.test(n) ? '' : '’s'}`; };
const when = (f: Fact) => periodLabel(f.periodType!, f.periodEnd!);
const usable = (f: Fact) => f.company !== undefined && f.periodEnd != null && f.periodType !== undefined && f.metricKeys?.length === 1 && !f.derived && what(f) !== null;
const newestFirst = (a: Fact, b: Fact) => (b.periodEnd ?? '').localeCompare(a.periodEnd ?? '');

/** For each measure of each company: the newest figure, the one before it when `years` allows, and which newer year has none. `all` is everything we looked up. */
export function sayFacts(facts: readonly Fact[], { measures, years, brief = false }: { measures: number; years: number; /** "Net NPA", as in a comparison of many. */ brief?: boolean }, all: Iterable<Fact> = facts): { text: string; citationIds: string[] } | null {
  const known = [...all], groups = [...Map.groupBy(facts.filter(usable), (f) => `${f.company!.id} ${f.metricKeys![0]} ${f.periodType}`).values()].map((g) => g.sort(newestFirst)).slice(0, measures);
  const said = groups.flatMap((g) => {
    const [now, ...before] = g.filter((f) => f.value !== null).slice(0, years), name = `${owner(g[0])} ${(brief && LABEL[g[0].metricKeys![0]]) || small(what(g[0])!)}`, many = /(?:loans|days|deposits|borrowings)$/i.test(name);
    // Where we have a figure of some other year, only the year without one may be called missing.
    const some = known.some((f) => f.value !== null && f.company?.id === g[0].company!.id && f.metricKeys?.length === 1 && f.metricKeys[0] === g[0].metricKeys![0]);
    const empty = g.filter((f) => f.value === null).slice(0, some ? 2 : 1).map((f) => ({ text: `${name} ${many ? 'are' : 'is'} not available${some || f.periodType === 'QUARTER' ? ` for the ${when(f)}` : ''}.`, facts: [f] }));
    if (!now) return empty;
    const older = before.map((f) => `, against ${displayValue(f.value, f.unit, f.currency)} in the ${when(f)}`).join('');
    return [{ text: `${name} ${many ? 'were' : 'was'} ${displayValue(now.value, now.unit, now.currency)} in the ${when(now)}${older}.`, facts: [now, ...before] }, ...empty];
  });
  return said.length ? { text: said.map((s) => s.text).join(' '), citationIds: [...new Set(said.flatMap((s) => s.facts.map((f) => f.id)))] } : null;
}

/** The facts behind a refused sentence: what it gives a figure of, under whatever name, and what it says is missing. */
function meant(sentence: string, cited: readonly Fact[], evidence: EvidenceIndex, find: Finder): Fact[] {
  const numbers = valuesIn(sentence), stated = cited.filter((f) => f.value !== null && numbers.some((n) => matchesFact({ ...n, claimedSign: 0 }, f)));
  const owners = new Set(cited.flatMap((f) => f.company?.id ?? [])), lost = clausesOf(sentence, find).filter((c) => c.missing), empty = cited.filter((f) => f.value === null && lost.some((c) => isIt(c, f)));
  // Not cited, but looked up: whatever we know of it is said, also when we do have the figure.
  return [...stated, ...(empty.length || evidence.aboutDocuments ? empty : [...evidence.facts.values()].filter((f) => f.company && lost.some((c) => c.key && isIt(c, f) && (c.who.length > 0 || owners.has(f.company!.id)))))];
}
const valuesIn = (text: string) => extractNumbers(normaliseText(text)).filter((n) => n.context === 'value');
type Finder = ReturnType<typeof companyFinder>;

/** Says that something is missing and gives no figure, so nothing else is lost with it. */
const onlyMissing = (s: string) => SAYS_MISSING.test(s) && findTerms(s).length > 0 && !valuesIn(s).some((n) => !/^\d{1,2}$/.test(n.digits));
type Said = { text: string; citationIds: string[] };
/** "It improved the most", said in a way we cannot check: the change of each cited company between the two cited years, with its true place. */
function changesMeant(cited: readonly Fact[], evidence: EvidenceIndex): Said | null {
  const all = [...evidence.facts.values()], year = (f: Fact) => Number(f.periodEnd?.slice(0, 4));
  const told = [...Map.groupBy(cited.filter((f) => usable(f) && f.value !== null && f.periodType === 'ANNUAL'), (f) => `${f.company!.id} ${f.metricKeys![0]}`).values()].filter((fs) => fs.length > 1).slice(0, 2).flatMap((fs) => {
    const years = fs.map(year).sort(), list = changesOf(all, fs[0].metricKeys![0], years[0], years.at(-1)!), mine = list.find((c) => c.company.id === fs[0].company!.id);
    return mine ? [changeInWords(mine, list, (id) => shortName(list.find((c) => c.company.id === id)!.company), !all.some((f) => usable(f) && f.value !== null && f.metricKeys![0] === fs[0].metricKeys![0] && year(f) > years.at(-1)!))] : [];
  });
  return told.length ? { text: told.map((t) => t.text).join(' '), citationIds: told.flatMap((t) => t.citationIds) } : null;
}
/** The block with its good sentences kept and the figures of the others said by our code. Null when nothing can be kept. */
function settleText(block: Said, title: string | undefined, evidence: EvidenceIndex, limits: { measures: number; years: number }, find: Finder, note: (sentence: string) => void): Said | null {
  const passes = (b: Said) => !checkText({ where: '', ...b, requireCitation: true, title }, evidence).length;
  const cited = block.citationIds.flatMap((id) => evidence.facts.get(id) ?? []);
  const sentences = sentencesOf(block.text), good = sentences.filter((s) => passes({ text: `${s}.`, citationIds: block.citationIds }));
  // What is missing is never lost with the sentence that said so. Whether it is true is seen when the notes are cleaned.
  for (const s of sentences) if (!good.includes(s)) note(s);
  const kept = good.map((s) => `${s}.`).join(' ');
  const rest = [...new Set(sentences.filter((s) => !good.includes(s)).flatMap((s) => meant(s, cited, evidence, find)))].filter((f) => !gives(kept, f, find));
  // "The lowest of them all" said in words we cannot check is a question of place, so the place we work out is what is said.
  const places = sentences.some((s) => !good.includes(s) && saysPlace(s)) ? rest.slice(0, 2).map((f) => (f.company ? placeInWords(f, [...evidence.facts.values()], shortName(f.company), small(what(f) ?? '')) : null)) : [];
  const moved = sentences.some((s) => !good.includes(s) && saysChange(s)) ? changesMeant(cited, evidence) : null;
  const ours = moved ? moved : places.length && places.every((x) => x !== null) ? { text: places.join(' '), citationIds: rest.slice(0, 2).map((f) => f.id) } : sayFacts(rest, limits, evidence.facts.values());
  if (!ours) return kept && good.length < sentences.length && sentences.every((s) => good.includes(s) || onlyMissing(s)) ? { text: kept, citationIds: block.citationIds } : null;
  const both = { text: [kept, ours.text].filter(Boolean).join(' '), citationIds: [...new Set([...block.citationIds, ...ours.citationIds])] };
  return kept && passes(both) ? both : passes(ours) ? ours : null;
}

/** Says again in our own words what was refused for its words only. What cannot be saved stays as it was, for the repair or the scissors. */
export function settle(answer: Answer, evidence: EvidenceIndex, failed: ReadonlySet<string>, blockKey: (s: number, b: number) => string): Answer {
  const find = companyFinder(evidence.companies?.values() ?? []), notes: string[] = [];
  const note = (sentence: string) => { for (const n of notesIn(sentence, find)) if (![...answer.gaps, ...notes].some((g) => saysTheSame(n, g, find))) notes.push(n); };
  const head = failed.has(HEADLINE) ? settleText({ text: answer.headline, citationIds: answer.headlineCitationIds }, undefined, evidence, { measures: 4, years: 2 }, find, note) : null;
  const headline = head ?? { text: answer.headline, citationIds: answer.headlineCitationIds };
  const seen = new Set<string>(), told = new Set([...headline.citationIds, ...answer.sections.flatMap((section, s) => section.blocks.flatMap((block, b) => (failed.has(blockKey(s, b)) ? [] : block.citationIds)))]);
  const sections = answer.sections.map((section, s) => ({ ...section, blocks: section.blocks.flatMap((block, b) => {
    const saved = failed.has(blockKey(s, b)) ? settleText(block, section.title, evidence, { measures: 3, years: 2 }, find, note) : null, now = saved ?? block;
    if (!saved && failed.has(blockKey(s, b)) && sentencesOf(block.text).every(onlyMissing)) return [];
    // Only what we wrote ourselves can say the same thing twice.
    if (seen.has(now.text) || (saved && saved.citationIds.every((id) => told.has(id)))) return [];
    if (saved) for (const id of saved.citationIds) told.add(id);
    seen.add(now.text);
    return [now];
  }) })).filter((s) => s.blocks.length);
  const first = sections[0]?.blocks[0], lead = !head && failed.has(HEADLINE) && first && sentencesOf(answer.headline).every(onlyMissing) ? first : headline;
  return { ...answer, headline: lead.text, headlineCitationIds: lead.citationIds, sections: sections.length ? sections : [{ title: answer.sections[0]?.title ?? '', blocks: [headline] }], ...(notes.length ? { gaps: [...answer.gaps, ...notes] } : {}) };
}

/** An answer must not lead with last year's figure when we looked up a newer one of the same measure. */
export function leadWithNewest(answer: Answer, evidence: EvidenceIndex, question: string): Answer {
  if (/\b(?:19|20)\d\d\b|\bfy\s?'?\d\d|\b(?:before|earlier|previous|first|pehle|pichh?le)\b/i.test(question)) return answer;
  const cited = answer.headlineCitationIds.flatMap((id) => evidence.facts.get(id) ?? []).filter(usable);
  if (!cited.length || cited.length !== answer.headlineCitationIds.length) return answer;
  // Each measure of each company by itself: one that is up to date does not excuse another that is not.
  const newest = [...Map.groupBy(cited, (f) => `${f.company!.id} ${f.metricKeys![0]} ${f.periodType}`).values()].map((g) => { const [last] = g.sort(newestFirst); return [...evidence.facts.values()].filter((o) => usable(o) && o.value !== null && newestFirst(o, last) < 0 && o.periodType === last.periodType && o.company!.id === last.company!.id && o.metricKeys![0] === last.metricKeys![0]).sort(newestFirst)[0] ?? last; });
  if (newest.every((f) => cited.includes(f))) return answer;
  const ours = sayFacts(newest, { measures: 4, years: 1 }, evidence.facts.values());
  return ours ? { ...answer, headline: ours.text, headlineCitationIds: ours.citationIds } : answer;
}

/** "The quarter's profit is not in the sources", said without a source, belongs with what is missing and not in the answer. */
export function movedToGaps(answer: Answer, evidence: EvidenceIndex): Answer {
  const find = companyFinder(evidence.companies?.values() ?? []), moved: string[] = [];
  const lacks = (text: string) => {
    for (const n of notesIn(text, find)) if (![...answer.gaps, ...moved].some((g) => saysTheSame(n, g, find))) moved.push(n);
    return SAYS_MISSING.test(text) && findTerms(text).length > 0;
  };
  if (!answer.headlineCitationIds.length) lacks(answer.headline);
  const sections = answer.sections.map((s) => ({ ...s, blocks: s.blocks.filter((b) => b.citationIds.length > 0 || !lacks(b.text)) })).filter((s) => s.blocks.length);
  return moved.length || sections.length !== answer.sections.length || sections.some((s, i) => s.blocks.length !== answer.sections[i].blocks.length) ? { ...answer, sections, gaps: [...answer.gaps, ...moved] } : answer;
}

/** Adds the figures that a draft called missing and we have, one block for each measure. What a sentence with that source already gives is not said again. */
export function withHeld(answer: Answer, held: readonly Fact[], evidence: EvidenceIndex, brief = false): Answer {
  const uses = [{ text: answer.headline, citationIds: answer.headlineCitationIds }, ...answer.sections.flatMap((s) => s.blocks)], known = [...evidence.facts.values()], find = companyFinder(evidence.companies?.values() ?? []);
  const unsaid = held.filter((f) => usable(f) && !uses.some((u) => u.citationIds.includes(f.id) && gives(u.text, f, find)));
  const blocks = [...Map.groupBy(unsaid, (f) => f.metricKeys![0]).values()].flatMap((g) => sayFacts(g, { measures: g.length, years: g.length, brief }, known) ?? []);
  if (!blocks.length) return answer;
  const title = 'What the numbers show', at = answer.sections.findIndex((s) => s.title === title);
  return { ...answer, sections: at < 0 ? [...answer.sections, { title, blocks }] : answer.sections.map((s, i) => (i === at ? { ...s, blocks: [...s.blocks, ...blocks] } : s)) };
}
