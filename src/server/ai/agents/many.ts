import { shortName } from '../../../features/company/name.ts';
import type { InstrumentRef, MetricPoint } from '../../../contracts/index.ts';
import type { Answer } from '../../../contracts/copilot.ts';
import { sharedYear, yearCompared, type ChangeYears } from '../../finance/change.ts';
import { measured, mergedBetween, unlikeOthers, type Shown } from '../../boards/stated.ts';
import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { list } from '../../../lib/board/rules.ts';
import { BOARD_LIMITS } from '../../../contracts/board.ts';
import { askedChange, askedYear, canChange, changeYears, wantsFall, type AskedChange } from '../evidence/change.ts';
import { displayValue } from '../evidence/format.ts';
import type { EvidenceLedger } from '../evidence/ledger.ts';
import { inAskedOrder, overviewMetrics, topicMetrics } from '../evidence/topics.ts';
import { lowerFirst, newestFirst } from '../tools/market-tools.ts';
import type { AiDeps } from '../types.ts';
import { changeInWords, changeLines, changesOf, furthest, labelOf, pairOf, type Told } from '../validation/changes.ts';
import type { Fact } from '../validation/factsheet.ts';
import { findTerms } from '../validation/terms.ts';
import { asksWhatLenderOwes } from '../evidence/lender-debt.ts';
import { placeInWords, rankingLines, saysPlace } from '../validation/ranking.ts';
import type { CompanySpot } from '../validation/comparison.ts';
import { notesIn, saysTheSame } from '../validation/missing.ts';
import { sayFacts } from '../validation/settle.ts';
import type { CopilotSession } from './session.ts';

/** How far each company moved, when that is what is asked. `newest`: counted to the latest year. */
export interface ManyChange extends ChangeYears { keys: string[]; way: AskedChange['way']; newest: boolean; /** The years that were asked for, when we have no such years. */ instead: { from: number | null; to: number | null } }
/** A question about many companies with every yearly figure it needs, fetched once for the board and for the answer. */
export interface Many { companies: InstrumentRef[]; /** The one the question is about. */ focus: InstrumentRef | null; keys: string[]; points: ReadonlyMap<string, readonly MetricPoint[]>; change: ManyChange | null; /** The year that was asked for, and the one it is about by measure: that year, or the nearest we have. */ year: number | null; level: ReadonlyMap<string, number> }

const MOST_MEASURES = 8;
/** The measures a question about many companies is about. Amounts only say who is big, so they are left out unless asked for by name. */
export function measuresForMany(question: string, entityType: Parameters<typeof overviewMetrics>[0], onBoard: readonly string[] = []): string[] {
  const { asked } = topicMetrics(question, entityType);
  return (asked.length ? inAskedOrder(question, asked) : onBoard.length ? [...onBoard] : overviewMetrics(entityType).filter((k) => METRIC_BY_KEY.get(k)?.unit !== 'currency').slice(0, 4)).slice(0, MOST_MEASURES);
}

const yearOf = (p: { periodEnd: string }) => Number(p.periodEnd.slice(0, 4));
export async function loadMany(asked: Pick<Many, 'companies' | 'focus'> & { onBoard?: readonly string[] }, question: string, deps: Pick<AiDeps, 'market'>): Promise<Many> {
  const { companies, focus, onBoard } = asked, keys = [...new Set(companies.flatMap((c) => measuresForMany(question, c.entityType, onBoard)))].slice(0, MOST_MEASURES);
  const points = new Map(await Promise.all(companies.map(async (c) => [c.id, (await deps.market.getMetrics(c.id, keys, { periodType: 'ANNUAL', limit: BOARD_LIMITS.maxYears })).filter((p) => p.periodType === 'ANNUAL')] as const)));
  const spec = askedChange(question), moving = keys.filter(canChange), held = (k: string) => companies.flatMap((c) => (points.get(c.id) ?? []).filter((p) => p.key === k && p.status === 'OK' && p.value !== null).map(yearOf));
  const years = spec && moving.length ? changeYears(spec, held(moving[0])) : null;
  const year = years ? years.to : askedYear(question), level = new Map(years || year === null ? [] : keys.flatMap((k) => { const y = yearCompared(year, held(k)); return y === null ? [] : [[k, y] as const]; }));
  return { companies, focus, keys, points, year, level, change: spec && years ? { ...years, keys: moving, way: spec.way, newest: years.to === sharedYear(held(moving[0])), instead: { from: spec.from !== null && spec.from !== years.from && spec.from !== years.to ? spec.from : null, to: spec.to !== null && spec.to !== years.to ? spec.to : null } } : null };
}

const nameIn = (companies: readonly InstrumentRef[]) => (id: string) => { const c = companies.find((x) => x.id === id); return c ? shortName(c) : id; };
/** Every change of one measure, from the figures of the run. */
const changesFor = (key: string, c: ManyChange, facts: readonly Fact[]) => changesOf(facts, key, c.from, c.to);
/** One line for each company and measure with all its years, so that nothing we hold can be called missing. */
function historyLines(facts: ReturnType<EvidenceLedger['addFact']>[], nameOf: (id: string) => string): string[] {
  return [...Map.groupBy(facts, (f) => `${f.metricKeys![0]} | ${nameOf(f.company!.id)}`)].map(([what, own]) => `${what} | ${own.map((f) => `${f.periodEnd!.slice(0, 10)}: ${f.value === null ? `not available${f.reason ? ` (${f.reason})` : ''}` : displayValue(f.value, f.unit, f.currency)} (${f.id})${f.caution && f.value !== null ? ` NOTE: ${f.caution}` : ''}`).join('; ')}`);
}

/** Puts every figure in the ledger and every measure in order, so the model has nothing to look up and no place or change to work out. */
export function gatherMany({ input, ledger }: CopilotSession): string {
  const { companies, focus, keys, points, change } = input.many!, nameOf = nameIn(companies);
  const facts = companies.flatMap((c) => keys.flatMap((k) => newestFirst(points.get(c.id)!.filter((p) => p.key === k)).flatMap((p) => ledger.addMetric(c, p, unlikeOthers(p, companies.map((o) => points.get(o.id)!.find((x) => x.key === k && yearOf(x) === yearOf(p)))) ?? undefined) ?? [])));
  const absent = keys.flatMap((k) => { const none = companies.filter((c) => !facts.some((f) => f.company!.id === c.id && f.metricKeys![0] === k)).map((c) => shortName(c)); return none.length ? [`${k}: we hold no figure for ${none.join(', ')}.`] : []; });
  const changes = change ? change.keys.flatMap((k) => { const all = changesFor(k, change, facts); for (const c of all) ledger.changes.add(pairOf(c.from, c.to)); return changeLines(all, nameOf, change.newest, companies.filter((c) => !all.some((x) => x.company.id === c.id)).map((c) => shortName(c))); }) : [];
  const ready = readyFor({ input, ledger }), line = (t: Told) => `"${t.text}" (${t.citationIds.join(', ')})`;
  return [
    focus ? `The question is about ${shortName(focus)}, compared with the others.` : 'The question is about all of them alike.',
    `FACTS (measure | company | last day of the year: value (id)), newest first. This is everything we hold.\n${[...historyLines(facts, nameOf), ...absent].join('\n')}`,
    `PLACES\n${rankingLines(facts, lowerFirst, (f) => nameOf(f.company!.id), input.many!.year).join('\n') || 'none'}`,
    ...(changes.length ? [`CHANGES\n${changes.join('\n')}`] : []),
    `READY\n${[...(ready.headline ? [`Headline: ${line(ready.headline)}`] : []), ...ready.sections.map((x) => `Section "${x.title}":\n${x.blocks.map((t) => `- ${line(t)}`).join('\n')}`)].join('\n')}`,
  ].join('\n\n');
}

/** Only the words of a report can say why something happened. Everything else about these measures is in the facts already. */
const NEEDS_WORDS = /\b(?:why|reasons?|causes?d?|because|explain\w*|management|said|says?|commentary|mention\w*|kyu?[no]n?|wajah)\b/i, NOT_WHY = /\bwhy\s+(?:\w+(?:['’]t)?)\s+(?:we|i|you|it|this|they|there|the\s+\w+)\b[^.?!]*?\b(?:see|show\w*|find|get|display\w*|visible|compar\w*)\b/i;
export const needsNoTools = (question: string, { companies, keys }: Many): boolean => companies.every((c) => topicMetrics(question, c.entityType).asked.every((k) => keys.includes(k))) && companies.some((c) => topicMetrics(question, c.entityType).asked.length > 0) && !companies.some((c) => asksWhatLenderOwes(question, c.entityType)) && !findTerms(question).some((t) => ![...t.keys].some((k) => METRIC_BY_KEY.has(k))) && !NEEDS_WORDS.test(question.replace(NOT_WHY, ' '));

const WHO = /\b(?:which|who|whose|most|kaun\w*|kis\w*|konsa|sabse)\b/i;
/** What was asked, "which moved the most", said by code when the answer does not lead with it. */
export function changeHeadline({ input, ledger }: CopilotSession): Told | null {
  const { many, question } = input, change = many?.change;
  if (!change) return null;
  if (!WHO.test(question)) return many.focus ? joined(change.keys.slice(0, 2).flatMap((k) => { const all = changesFor(k, change, [...ledger.facts.values()]), mine = all.find((c) => c.company.id === many.focus!.id); return mine ? changeInWords(mine, all, nameIn(many.companies), change.newest) : []; })) : null;
  return joined(change.keys.slice(0, 2).flatMap((k) => furthest(changesFor(k, change, [...ledger.facts.values()]), wantsFall(change.way, k), nameIn(many.companies), change.newest) ?? []));
}
const joined = (said: readonly Told[]): Told | null => (said.length ? { text: said.map((s) => s.text).join(' '), citationIds: [...new Set(said.flatMap((s) => s.citationIds))] } : null);

export interface Ready { /** Set when another year than the latest was asked for, so that places of the latest are no answer. */ year?: number; headline: Told | null; sections: { title: string; blocks: Told[] }[] }
/** The core of the answer in sentences that pass our own check: who is at each end, where the company asked about stands, and how it moved. */
export function readyFor({ input, ledger }: Pick<CopilotSession, 'input' | 'ledger'>): Ready {
  const { companies, focus, keys, change, level } = input.many!, nameOf = nameIn(companies), facts = [...ledger.facts.values()];
  if (change) {
    const blocks = change.keys.flatMap((k) => {
      const all = changesFor(k, change, facts), down = wantsFall(change.way, k), order = down ? all : [...all].reverse(), with_ = order.filter((c) => (down ? c.points < 0 : c.points > 0)), against = order.filter((c) => (down ? c.points > 0 : c.points < 0)).reverse();
      const picked = new Set([...with_.slice(0, 2), ...against.slice(0, 2), ...all.filter((c) => c.company.id === focus?.id)]);
      return all.length < 3 ? [] : joined([...picked].map((c) => changeInWords(c, all, nameOf, change.newest))) ?? [];
    });
    if (blocks.length) return { headline: changeHeadline({ input, ledger } as CopilotSession), sections: [{ title: 'What changed', blocks }] };
  }
  const place = (f: Fact): Told[] => { const text = placeInWords(f, facts, nameOf(f.company!.id), labelOf(f.metricKeys![0])); return text ? [{ text, citationIds: [f.id] }] : []; };
  const latest = (k: string) => { const have = facts.filter((f) => f.metricKeys?.[0] === k && !f.unlike && !f.derived && f.value !== null && f.periodEnd), year = yearCompared(input.many!.year, have.map((f) => yearOf({ periodEnd: f.periodEnd! }))); return have.filter((f) => yearOf({ periodEnd: f.periodEnd! }) === year).sort((x, y) => x.value! - y.value!); };
  const shows = keys.flatMap((k) => { const all = latest(k); if (all.length < 3) return []; const ends = [all[0], all.at(-1)!], mine = all.find((f) => f.company!.id === focus?.id); return joined([...ends, ...(mine && !ends.includes(mine) ? [mine] : [])].flatMap(place)) ?? sayFacts(ends, { measures: 2, years: 1, brief: true }) ?? []; });
  const own = focus ? keys.flatMap((k) => sayFacts(newestFacts(facts, focus.id, k).filter((f) => !level.has(k) || yearOf({ periodEnd: f.periodEnd! }) <= level.get(k)!).slice(0, 2), { measures: 1, years: 2, brief: true }) ?? []) : [];
  const front = keys.slice(0, 3).flatMap((k) => { const all = latest(k), f = focus ? all.find((x) => x.company!.id === focus.id) ?? newestFacts(facts, focus.id, k).find((x) => x.value !== null) : METRIC_BY_KEY.get(k)?.higherIsBetter === false ? all[0] : all.at(-1); return !f || all.length < 3 ? [] : place(f).length ? place(f) : sayFacts([f], { measures: 1, years: 1, brief: true }) ?? []; });
  return { ...(level.size ? { year: [...level.values()][0] } : {}), headline: joined(front), sections: [...(shows.length ? [{ title: 'What the numbers show', blocks: shows }] : []), ...(own.length ? [{ title: 'What changed', blocks: own }] : [])] };
}
const newestFacts = (facts: readonly Fact[], id: string, key: string) => facts.filter((f) => f.company?.id === id && f.metricKeys?.[0] === key && !f.derived && f.periodEnd).sort((a, b) => b.periodEnd!.localeCompare(a.periodEnd!));

/** Puts in what the model left out or said in words we had to refuse. What it said well stays. `passes`: whether a text passes the check. */
export function withCore(answer: Answer, ready: Ready, passes: (t: Told, title?: string) => boolean, companiesIn: (text: string) => CompanySpot[]): Answer {
  const good = answer.sections.map((s) => ({ ...s, blocks: s.blocks.filter((b) => passes(b, s.title) && !(ready.year && saysPlace(b.text))) })), own = new Set(ready.sections.map((s) => s.title));
  // What rests on nothing but figures of one of our blocks says it a second time.
  const isNew = (h: Told) => !ready.sections.some((r) => r.blocks.some((b) => h.citationIds.every((id) => b.citationIds.includes(id))));
  // A block of ours is there already when one of the same section rests on the same figures.
  const sections = ready.sections.map((r) => { const have = good.filter((s) => s.title === r.title).flatMap((s) => s.blocks), told = (b: Told) => have.find((h) => b.citationIds.every((id) => h.citationIds.includes(id))); const used = r.blocks.map((b) => told(b) ?? b); return { title: r.title, blocks: [...used, ...have.filter((h) => !used.includes(h) && isNew(h))] }; });
  const lead = ready.headline && (ready.year || !passes({ text: answer.headline, citationIds: answer.headlineCitationIds })) ? ready.headline : null;
  // A sentence that goes may have said that something else is missing. Whether that is true is seen when the notes are cleaned.
  const gone = [...(lead ? [answer.headline] : []), ...answer.sections.flatMap((s) => s.blocks.filter((b) => !passes(b, s.title)).map((b) => b.text))], gaps = [...answer.gaps];
  for (const n of gone.flatMap((text) => notesIn(text, companiesIn))) if (!gaps.some((g) => saysTheSame(n, g, companiesIn))) gaps.push(n);
  return { ...answer, gaps, ...(lead ? { headline: lead.text, headlineCitationIds: lead.citationIds } : {}), sections: [...sections, ...good.filter((s) => !own.has(s.title)).map((s) => ({ ...s, blocks: s.blocks.filter(isNew) })).filter((s) => s.blocks.length)] };
}
/** Every company's change in our words, in order, for an answer without a model. */
export const changesTold = (key: string, { companies, change }: Many, facts: readonly Fact[]): Told[] => { const all = change ? changesFor(key, change, facts) : []; return all.length < 3 ? [] : (METRIC_BY_KEY.get(key)?.higherIsBetter === false ? all : [...all].reverse()).map((c) => changeInWords(c, all, nameIn(companies), change!.newest)); };
/** Which figure we lack for whom, by measure and year, from what was looked up. So nobody is left out in silence, and nothing we hold is called missing. */
export function lackingNotes({ input, ledger }: { input: { question: string; many?: Many }; ledger: EvidenceLedger }): string[] {
  const { many, question } = input;
  if (!many) return [];
  const { change, companies, keys } = many, facts = [...ledger.facts.values()].filter((f) => f.metricKeys?.length === 1 && !f.derived && f.value !== null && f.periodEnd && f.periodType === 'ANNUAL');
  const has = (id: string, k: string, y: number) => facts.some((f) => f.company?.id === id && f.metricKeys![0] === k && yearOf({ periodEnd: f.periodEnd! }) === y);
  const latest = (k: string) => yearCompared(many.year, facts.filter((f) => f.metricKeys![0] === k).map((f) => yearOf({ periodEnd: f.periodEnd! })));
  return [...new Set([
    ...(!change ? keys.flatMap((k) => { const y = latest(k), later = companies.filter((c) => facts.some((f) => f.company?.id === c.id && f.metricKeys![0] === k && yearOf({ periodEnd: f.periodEnd! }) > (y ?? 0))); return many.year === null && y !== null && later.length ? [`${METRIC_BY_KEY.get(k)!.label}: only ${later.map((c) => shortName(c)).join(' and ')} ${later.length === 1 ? 'has' : 'have'} a newer figure so far, so the order is that of ${y}.`] : []; }) : []),
    ...(change?.instead.from ? [`We do not hold figures for ${change.instead.from} for enough of these companies, so the change is counted from ${change.from}.`] : []),
    ...(change?.instead.to ? [`We do not hold figures for ${change.instead.to} for enough of these companies, so the change is counted up to ${change.to}.`] : []),
    ...(!change && many.year !== null ? keys.flatMap((k) => { const y = latest(k); return y === null || y === many.year ? [] : [`${METRIC_BY_KEY.get(k)!.label}: we do not hold figures for ${many.year} for enough of these companies, so the order is that of ${y}.`]; }) : []),
    ...keys.flatMap((k) => {
      const merged = change?.keys.includes(k) ? changesFor(k, change, facts).flatMap((c) => mergedBetween(c.company.id, nameIn(companies)(c.company.id), c.from.periodEnd!.slice(0, 10), c.to.periodEnd!.slice(0, 10))) : [];
      const other = Map.groupBy(facts.filter((f) => f.metricKeys![0] === k && f.unlike && yearOf({ periodEnd: f.periodEnd! }) === (change?.keys.includes(k) ? change.to : latest(k))), (f) => f.unlike!);
      const beside = [...other].map(([why, fs]) => `${METRIC_BY_KEY.get(k)!.label}: ${list(fs.map((f) => `${nameIn(companies)(f.company!.id)}, at ${displayValue(f.value, f.unit, f.currency)} in ${f.periodEnd!.slice(0, 4)}`))}, ${fs.length === 1 ? 'stands' : 'stand'} beside the order and not in it, because ${why}.`);
      const years = change?.keys.includes(k) ? [change.from, change.to] : [latest(k)].filter((y) => y !== null);
      const out = companies.flatMap((c) => { const none = years.filter((y) => !has(c.id, k, y)); return none.length ? [`${shortName(c)} (${none.join(' and ')})`] : []; });
      if (!facts.some((f) => f.metricKeys![0] === k)) return companies.some((c) => topicMetrics(question, c.entityType).asked.includes(k)) ? [`${METRIC_BY_KEY.get(k)!.label}: we do not have a figure of any of these companies.`] : [];
      if (change && !companies.some((c) => years.every((y) => has(c.id, k, y)))) return [`${METRIC_BY_KEY.get(k)!.label}: we do not have both ${years.join(' and ')} for any of these companies, so there is no order of changes.`];
      return out.length && out.length < companies.length ? [`${METRIC_BY_KEY.get(k)!.label}: we do not have the figure of ${out.join(', ')}, so ${out.length === 1 ? 'it is' : 'they are'} left out of the order.`, ...beside, ...merged] : [...beside, ...merged];
    }),
  ])];
}

/** The reason a cited figure is not like the others, for a question about a few companies. */
export const unlikeNotes = (cited: readonly string[], ledger: EvidenceLedger): string[] => [...new Set([...new Set(cited)].flatMap((id) => { const f = ledger.facts.get(id); return f?.unlike && f.company && f.metricKeys ? [`${shortName(f.company)}, ${labelOf(f.metricKeys[0])}: ${f.unlike}.`] : []; }))];
/** How the net interest margin is measured differs between banks and between reports, so it is said beside every answer that uses one. */
export function marginNotes(cited: readonly string[], ledger: EvidenceLedger): string[] {
  const used = [...new Set(cited)].flatMap((id) => ledger.facts.get(id) ?? []).filter((f) => f.stated && f.metricKeys?.[0] === 'nim' && f.company);
  const newest = [...Map.groupBy(used, (f) => f.company!.id).values()].map((fs) => fs.reduce((a, b) => ((b.periodEnd ?? '') > (a.periodEnd ?? '') ? b : a)));
  if (!newest.length) return [];
  return measured(newest.map((f): Shown => ({ key: 'nim', label: METRIC_BY_KEY.get('nim')!.label, name: shortName(f.company!), points: [{ key: 'nim', periodType: 'ANNUAL', periodEnd: f.periodEnd!, value: f.value, currency: null, status: 'OK', reason: null, formulaVersion: '', provenance: null, stated: f.stated! }] })));
}
