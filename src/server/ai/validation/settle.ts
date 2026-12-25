import { shortName } from '../../../features/company/name.ts';
import type { Answer } from '../../../contracts/copilot.ts';
import { displayValue, periodLabel } from '../evidence/format.ts';
import { checkText, HEADLINE, type EvidenceIndex } from './answer.ts';
import { companyFinder } from './binding.ts';
import type { Fact } from './factsheet.ts';
import { extractNumbers, matchesFact, normaliseText } from './grounding.ts';
import { changeInWords, changesOf, saysChange } from './changes.ts';
import { LABEL, placeInWords, saysPlace } from './ranking.ts';
import { sentencesOf } from './sentences.ts';
import { findTerms } from './terms.ts';

/**
 * A refused sentence is often a true figure in words the checker cannot vouch for. Its figure is then said again by our own
 * code, from the cited fact. The model's words are gone and the figure comes from the database, so nothing false gets in.
 * A sentence without such a figure stays refused.
 */
/** Any way of saying that a figure is not there. */
export const SAYS_MISSING = /\b(?:not|n['’]t)\s+(?:\w+\s+){0,3}(?:available|in\s+(?:the|our)|given|reported|held|shown|listed|included|provided|have|found)\b|\bunavailable\b|\bmissing\b|\bno\s+(?:\w+\s+){0,4}(?:figure|data|value|number)s?\b|\bcannot\s+be\s+(?:checked|answered|given|confirmed)\b/i;
const what = (f: Fact) => { const m = /:\s*(.+?),\s*(?:year|quarter) to\b/i.exec(f.label); return m ? m[1].replace(/\s*\([^)]*\)/g, '') : null; };
const small = (label: string) => (/^\p{Lu}\p{Ll}/u.test(label) && !/^(?:Beneish|Piotroski|Altman)/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label);
const owner = (f: Fact) => { const n = shortName(f.company!); return `${n}${/s$/.test(n) && !/[’']s$/.test(n) ? '’' : /[’']s$/.test(n) ? '' : '’s'}`; };
const when = (f: Fact) => periodLabel(f.periodType!, f.periodEnd!);
const usable = (f: Fact) => f.company !== undefined && f.periodEnd != null && f.periodType !== undefined && f.metricKeys?.length === 1 && !f.derived && what(f) !== null;
const newestFirst = (a: Fact, b: Fact) => (b.periodEnd ?? '').localeCompare(a.periodEnd ?? '');

/** One sentence for each measure of each company: the newest figure, and the one before it when `years` allows. */
export function sayFacts(facts: readonly Fact[], { measures, years, brief = false }: { measures: number; years: number; /** "Net NPA", as in a comparison of many. */ brief?: boolean }): { text: string; citationIds: string[] } | null {
  const groups = [...Map.groupBy(facts.filter(usable), (f) => `${f.company!.id} ${f.metricKeys![0]} ${f.periodType}`).values()].map((g) => g.sort(newestFirst)).slice(0, measures);
  const said = groups.map((g) => {
    const [now, ...before] = g.filter((f) => f.value !== null).slice(0, years), name = `${owner(g[0])} ${(brief && LABEL[g[0].metricKeys![0]]) || small(what(g[0])!)}`, many = /(?:loans|days|deposits|borrowings)$/i.test(name);
    if (!now) return { text: `${name} ${many ? 'are' : 'is'} not available.`, facts: [g[0]] };
    const older = before.map((f) => `, against ${displayValue(f.value, f.unit, f.currency)} in the ${when(f)}`).join('');
    return { text: `${name} ${many ? 'were' : 'was'} ${displayValue(now.value, now.unit, now.currency)} in the ${when(now)}${older}.`, facts: [now, ...before] };
  });
  return said.length ? { text: said.map((s) => s.text).join(' '), citationIds: [...new Set(said.flatMap((s) => s.facts.map((f) => f.id)))] } : null;
}

/** The cited facts that a refused sentence gives a figure of, or says are missing. */
function meant(sentence: string, cited: readonly Fact[], evidence?: EvidenceIndex): Fact[] {
  const numbers = extractNumbers(normaliseText(sentence)).filter((n) => n.context === 'value').map((n) => ({ ...n, claimedSign: 0 as const }));
  const stated = cited.filter((f) => f.value !== null && numbers.some((n) => matchesFact(n, f)));
  if (!SAYS_MISSING.test(sentence)) return stated;
  const keys = findTerms(sentence).map((t) => t.keys), about = (f: Fact) => f.metricKeys?.length === 1 && keys.some((k) => k.has(f.metricKeys![0])), empty = cited.filter((f) => f.value === null && about(f));
  if (empty.length || !evidence) return [...stated, ...empty];
  // Not cited, but looked up: whatever we know of it is said, also when we do have the figure.
  const named = new Set(companyFinder(evidence.companies?.values() ?? [])(sentence).map((c) => c.id)), ids = named.size ? named : new Set(cited.flatMap((f) => f.company?.id ?? []));
  const exact = keys.filter((k) => [...k].filter((x) => !x.startsWith('x:')).length === 1);
  return [...stated, ...[...evidence.facts.values()].filter((f) => f.company && ids.has(f.company.id) && f.metricKeys?.length === 1 && exact.some((k) => k.has(f.metricKeys![0])))];
}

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
function settleText(block: Said, title: string | undefined, evidence: EvidenceIndex, limits: { measures: number; years: number }): Said | null {
  const passes = (b: Said) => !checkText({ where: '', ...b, requireCitation: true, title }, evidence).length;
  const cited = block.citationIds.flatMap((id) => evidence.facts.get(id) ?? []);
  const sentences = sentencesOf(block.text), good = sentences.filter((s) => passes({ text: `${s}.`, citationIds: block.citationIds }));
  const kept = good.map((s) => `${s}.`).join(' '), has = (f: Fact) => meant(kept, [f]).length > 0;
  const rest = [...new Set(sentences.filter((s) => !good.includes(s)).flatMap((s) => meant(s, cited, evidence)))].filter((f) => !has(f));
  // "The lowest of them all" said in words we cannot check is a question of place, so the place we work out is what is said.
  const places = sentences.some((s) => !good.includes(s) && saysPlace(s)) ? rest.slice(0, 2).map((f) => (f.company ? placeInWords(f, [...evidence.facts.values()], shortName(f.company), small(what(f) ?? '')) : null)) : [];
  const moved = sentences.some((s) => !good.includes(s) && saysChange(s)) ? changesMeant(cited, evidence) : null;
  const ours = moved ? moved : places.length && places.every((x) => x !== null) ? { text: places.join(' '), citationIds: rest.slice(0, 2).map((f) => f.id) } : sayFacts(rest, limits);
  if (!ours) return null;
  const both = { text: [kept, ours.text].filter(Boolean).join(' '), citationIds: block.citationIds };
  return kept && passes(both) ? both : passes(ours) ? ours : null;
}

/** Says again in our own words what was refused for its words only. What cannot be saved stays as it was, for the repair or the scissors. */
export function settle(answer: Answer, evidence: EvidenceIndex, failed: ReadonlySet<string>, blockKey: (s: number, b: number) => string): Answer {
  const head = failed.has(HEADLINE) ? settleText({ text: answer.headline, citationIds: answer.headlineCitationIds }, undefined, evidence, { measures: 4, years: 2 }) : null;
  const headline = head ?? { text: answer.headline, citationIds: answer.headlineCitationIds };
  const seen = new Set<string>(), told = new Set([...headline.citationIds, ...answer.sections.flatMap((section, s) => section.blocks.flatMap((block, b) => (failed.has(blockKey(s, b)) ? [] : block.citationIds)))]);
  const sections = answer.sections.map((section, s) => ({ ...section, blocks: section.blocks.flatMap((block, b) => {
    const saved = failed.has(blockKey(s, b)) ? settleText(block, section.title, evidence, { measures: 3, years: 2 }) : null, now = saved ?? block;
    // Only what we wrote ourselves can say the same thing twice.
    if (seen.has(now.text) || (saved && saved.citationIds.every((id) => told.has(id)))) return [];
    if (saved) for (const id of saved.citationIds) told.add(id);
    seen.add(now.text);
    return [now];
  }) })).filter((s) => s.blocks.length);
  return { ...answer, headline: headline.text, headlineCitationIds: headline.citationIds, sections: sections.length ? sections : [{ title: answer.sections[0]?.title ?? '', blocks: [headline] }] };
}

/** An answer must not lead with last year's figure when we looked up a newer one of the same measure. */
export function leadWithNewest(answer: Answer, evidence: EvidenceIndex, question: string): Answer {
  if (/\b(?:19|20)\d\d\b|\bfy\s?'?\d\d|\b(?:before|earlier|previous|first|pehle|pichh?le)\b/i.test(question)) return answer;
  const cited = answer.headlineCitationIds.flatMap((id) => evidence.facts.get(id) ?? []).filter(usable);
  if (!cited.length || cited.length !== answer.headlineCitationIds.length) return answer;
  const newest = cited.map((f) => [...evidence.facts.values()].filter((o) => usable(o) && o.value !== null && o.periodType === f.periodType && o.company!.id === f.company!.id && o.metricKeys![0] === f.metricKeys![0]).sort(newestFirst)[0] ?? f);
  if (cited.some((f) => newest.includes(f))) return answer;
  const ours = sayFacts(newest, { measures: 3, years: 1 });
  return ours ? { ...answer, headline: ours.text, headlineCitationIds: ours.citationIds } : answer;
}

/** "The quarter's profit is not in the sources", said without a source, belongs with what is missing and not in the answer. */
export function movedToGaps(answer: Answer, evidence: EvidenceIndex): Answer {
  const find = companyFinder(evidence.companies?.values() ?? []), moved: string[] = [];
  const lacks = (text: string) => {
    const found = sentencesOf(text).filter((s) => SAYS_MISSING.test(s)).flatMap((s) => { const terms = findTerms(s), [who] = find(s); return terms.filter((t) => !answer.gaps.some((g) => g.toLowerCase().includes(t.text.toLowerCase()))).map((t) => `${/\bquarter|\bthree\s+months\b/i.test(s) ? 'Quarterly ' : ''}${t.text}${who ? ` for ${who.text.replace(/[’']s$/, '')}` : ''} is not in the sources.`); });
    moved.push(...found);
    return SAYS_MISSING.test(text) && findTerms(text).length > 0;
  };
  if (!answer.headlineCitationIds.length) lacks(answer.headline);
  const sections = answer.sections.map((s) => ({ ...s, blocks: s.blocks.filter((b) => b.citationIds.length > 0 || !lacks(b.text)) })).filter((s) => s.blocks.length);
  return moved.length || sections.length !== answer.sections.length || sections.some((s, i) => s.blocks.length !== answer.sections[i].blocks.length) ? { ...answer, sections, gaps: [...answer.gaps, ...moved] } : answer;
}
