import type { Answer } from '../../../contracts/copilot.ts';
import { shortName } from '../../../features/company/name.ts';
import { displayValue, longDate } from '../evidence/format.ts';
import type { EvidenceLedger } from '../evidence/ledger.ts';
import { lowerFirst } from '../tools/market-tools.ts';
import { checkText } from '../validation/answer.ts';
import { companyFinder, EARLIER } from '../validation/binding.ts';
import { saysChange, labelOf } from '../validation/changes.ts';
import { yearsIn } from '../validation/comparison.ts';
import { sayFacts } from '../validation/settle.ts';
import type { Fact } from '../validation/factsheet.ts';
import { saysMovement } from '../validation/direction.ts';
import { extractNumbers, matchesFact, normaliseText } from '../validation/grounding.ts';
import { clausesOf, gives, isIt, notesIn, SAYS_MISSING, saysTheSame } from '../validation/missing.ts';
import { countable, saysPlace } from '../validation/ranking.ts';
import { sentencesOf } from '../validation/sentences.ts';

/*
 * The last touches on a checked answer, made by code: nothing is said twice, what we lack is no bad news about a company,
 * and what is asked for is said in full. Every figure stays the one that was checked.
 */
type Block = Answer['sections'][number]['blocks'][number];
type Finder = ReturnType<typeof companyFinder>;
const FOR = 'Evidence that supports the company', AGAINST = 'Evidence to worry about', NUMBERS = 'What the numbers show';
const withBlocks = (a: Answer, change: (b: Block, title: string) => Block[]): Answer => ({ ...a, sections: a.sections.map((s) => ({ ...s, blocks: s.blocks.flatMap((b) => change(b, s.title)) })).filter((s) => s.blocks.length) });
/** Keeps some sentences of a block, as they are written. */
const onlyThe = (b: Block, keep: (sentence: string) => boolean): Block[] => { const all = sentencesOf(b.text), left = all.filter(keep); return left.length === all.length ? [b] : left.length ? [{ ...b, text: left.map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(' ') }] : []; };
const DAY = /\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\p{L}*\s+\d{4}\b/giu;
const saysMore = (s: string) => saysPlace(s) || saysChange(s) || s.split(/\P{L}+/u).some(saysMovement);

/** A sentence whose every figure stands in the headline already, for the same measure, company and year. */
function withoutHeadlineAgain(a: Answer, ledger: EvidenceLedger, find: Finder): Answer {
  // A side that loses a sentence would no longer be a fair side.
  return withBlocks(a, (b, title) => (title === FOR || title === AGAINST || b.citationIds.some((id) => ledger.passages.has(id)) ? [b] : onlyThe(b, (s) => {
    if (a.headline.includes(s)) return false;
    const facts = b.citationIds.flatMap((id) => ledger.facts.get(id) ?? []).filter((f) => f.value !== null && gives(s, f, find));
    const loose = extractNumbers(normaliseText(s).replace(DAY, ' ')).some((n) => n.context === 'value' && !facts.some((f) => matchesFact({ ...n, claimedSign: 0 }, f)));
    return !facts.length || loose || (saysMore(s) && !saysMore(a.headline)) || !facts.every((f) => a.headlineCitationIds.includes(f.id) && gives(a.headline, f, find));
  })));
}
/** "Its free cash flow is not available" under "Evidence to worry about" reads like bad news. It is a gap in our data. */
function gapsApart(a: Answer, ledger: EvidenceLedger, find: Finder): Answer {
  const moved: string[] = [];
  const out = withBlocks(a, (b) => (b.citationIds.some((id) => ledger.passages.has(id)) ? [b] : onlyThe(b, (s) => {
    const clauses = clausesOf(s, find);
    if (!SAYS_MISSING.test(s) || !clauses.length || clauses.some((c) => !c.missing)) return true;
    for (const n of notesIn(s, find)) if (![...a.gaps, ...moved].some((g) => saysTheSame(n, g, find))) moved.push(n);
    return false;
  })));
  return { ...out, gaps: [...a.gaps, ...moved] };
}
/** "The year before that" asks for an older year and not for what changed since. The model has to find it. */
const OLDER = /\b(?:before|earlier|previous|prior|pehle|pichh?l[aei])\b/i;
const LONG_VIEW = /\b(?:years|since|trends?|histor\w*|decade|long(?:er)?[\s-]?term|over\s+time|saalon|saalo|pehle\s+se)\b|\b(?:19|20)\d\d\b|\bfy\s?'?\d\d/i;
const SPAN_WORDS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/**
 * "7.39% in 2026, against 20.88% in 2023" beside sentences that look one year back reads as if it did too. It is set
 * against the year before when we have that, and otherwise says how far back it goes. A question about more years keeps them.
 */
export function yearByYear(a: Answer, ledger: EvidenceLedger, question: string): Answer {
  const find = companyFinder(ledger.companies.values()), yearOf = (f: Fact) => Number(f.periodEnd!.slice(0, 4));
  const again = (text: string, ids: readonly string[]): Block | null => {
    if (sentencesOf(text).length !== 1) return null;
    const facts = ids.flatMap((id) => ledger.facts.get(id) ?? []).filter((f) => f.value !== null && f.metricKeys?.length === 1 && f.company && f.periodType === 'ANNUAL' && f.periodEnd && gives(text, f, find));
    if (facts.length !== 2 || facts.length !== ids.length || facts[0]!.metricKeys![0] !== facts[1]!.metricKeys![0] || facts[0]!.company!.id !== facts[1]!.company!.id) return null;
    const [now, then] = yearOf(facts[0]!) > yearOf(facts[1]!) ? [facts[0]!, facts[1]!] : [facts[1]!, facts[0]!], span = yearOf(now) - yearOf(then), m = /, against (\S+(?: (?:lakh )?crore| (?:billion|million))?) in the year to /.exec(text);
    if (span < 2 || !m || !SPAN_WORDS[span - 2]) return null;
    const before = LONG_VIEW.test(question) ? undefined : [...ledger.facts.values()].find((f) => f.value !== null && !f.derived && f.periodType === 'ANNUAL' && f.metricKeys?.length === 1 && f.metricKeys[0] === now.metricKeys![0] && f.company?.id === now.company!.id && f.periodEnd && yearOf(f) === yearOf(now) - 1);
    if (before) { const told = sayFacts([now, before], { measures: 1, years: 2 }); if (told) return told; }
    return { text: text.replace(m[0], `, against ${m[1]} ${SPAN_WORDS[span - 2]} years earlier, in the year to `), citationIds: [...ids] };
  };
  const head = again(a.headline, a.headlineCitationIds);
  return { ...withBlocks(a, (b) => [again(b.text, b.citationIds) ?? b]), ...(head ? { headline: head.text, headlineCitationIds: head.citationIds } : {}) };
}
const yearly = (f: Fact | undefined): f is Fact => f !== undefined && f.value !== null && !f.derived && f.periodType === 'ANNUAL' && f.metricKeys?.length === 1 && Boolean(f.company && f.periodEnd);
const measureOf = (f: Fact) => `${f.company!.id} ${f.metricKeys![0]}`;
/** One figure that fits two years, as when nothing changed, speaks of the year the text names, and of the newest when it names none. */
function ofItsYear(text: string, facts: readonly Fact[]): Fact[] {
  const numbers = extractNumbers(normaliseText(text)).filter((n) => n.context === 'value'), hits = (f: Fact) => numbers.flatMap((n, i) => (matchesFact({ ...n, claimedSign: 0 }, f) ? [i] : [])).join(), yearOf = (f: Fact) => Number(f.periodEnd!.slice(0, 4)), years = yearsIn(text), earlier = text.search(EARLIER) >= 0;
  return facts.filter((f) => {
    const twins = facts.filter((o) => o !== f && measureOf(o) === measureOf(f) && hits(o) === hits(f));
    if (!twins.length || hits(f).includes(',') || years.includes(yearOf(f))) return true;
    return earlier ? !years.length || years.includes(yearOf(f) + 1) : !years.length && twins.every((o) => yearOf(o) < yearOf(f));
  });
}
/** Measures of the headline that end with the newest year. For these the reader wants to know what changed in that year. */
export const wantsYearBefore = (a: Answer, question: string, facts: ReadonlyMap<string, Fact>): Fact[] => (LONG_VIEW.test(question) || OLDER.test(question) ? [] : [...new Map(a.headlineCitationIds.flatMap((id) => facts.get(id) ?? []).filter(yearly).sort((x, y) => x.periodEnd!.localeCompare(y.periodEnd!)).map((f) => [measureOf(f), f])).values()].slice(0, 4));
/**
 * What changed is told from the newest year on. A sentence that sets last year against the one before gives way to the
 * newest step, and a figure of the headline whose year before is told nowhere gets it.
 */
export function withNewestStep(a: Answer, ledger: EvidenceLedger, question: string): Answer {
  if (LONG_VIEW.test(question) || OLDER.test(question)) return a;
  const find = companyFinder(ledger.companies.values()), held = Map.groupBy([...ledger.facts.values()].filter(yearly), measureOf), given = (b: Block) => ofItsYear(b.text, b.citationIds.flatMap((id) => ledger.facts.get(id) ?? []).filter((f) => yearly(f) && gives(b.text, f, find)));
  /** The newest figure of a measure and the one of the year before, told by our own code. */
  const stepOf = (measure: string): Block | null => {
    const [now, ...older] = (held.get(measure) ?? []).toSorted((x, y) => y.periodEnd!.localeCompare(x.periodEnd!)), before = now && older.find((f) => Number(now.periodEnd!.slice(0, 4)) - Number(f.periodEnd!.slice(0, 4)) === 1), told = before && sayFacts([now, before], { measures: 1, years: 2 });
    return told && !checkText({ where: '', ...told, requireCitation: true }, ledger).length ? told : null;
  };
  const isSide = (title: string) => title === FOR || title === AGAINST, steps = new Set<string>();
  const told = (list: readonly Block[], step: Block) => list.some((b) => { const f = new Set(given(b).map((x) => x.id)); return step.citationIds.every((id) => f.has(id)); });
  const headline = { text: a.headline, citationIds: a.headlineCitationIds }, all = [headline, ...a.sections.flatMap((s) => s.blocks)];
  const renewed = withBlocks(a, (b, title) => {
    if (isSide(title) || b.citationIds.some((id) => ledger.passages.has(id))) return [b];
    const out: Block[] = [];
    let stale = false;
    for (const text of sentencesOf(b.text)) {
      const whole = /[.!?]$/.test(text) ? text : `${text}.`, facts = given({ text: whole, citationIds: b.citationIds }), by = [...Map.groupBy(facts, measureOf)];
      // Two years of one measure, and neither is the newest we hold.
      const renew = by.length > 0 && by.every(([m, own]) => own.length > 1 && own.every((f) => held.get(m)!.some((n) => n.periodEnd! > f.periodEnd!)) && stepOf(m));
      const clauses = clausesOf(whole, find), names = (f: Fact) => clauses.some((c) => c.term.keys.has(f.metricKeys![0]!));
      if (renew) {
        stale = true;
        for (const [m] of by) { const step = stepOf(m)!; if (!steps.has(m) && !told(all, step)) out.push(step); steps.add(m); }
        if (clauses.every((c) => !c.missing && facts.some((f) => c.term.keys.has(f.metricKeys![0]!)))) continue;
      }
      // What it says without a figure, as in "revenue rose", or beside the older step, stays and keeps its sources.
      const own = b.citationIds.filter((id) => { const f = ledger.facts.get(id); return !yearly(f) || facts.includes(f) || (names(f) && !by.some(([m]) => m === measureOf(f))); });
      out.push({ text: whole, citationIds: own.length ? own : b.citationIds });
    }
    return stale ? out : [b];
  });
  // Both figures, also when the headline has the one and a sentence the other.
  const now = new Set([headline, ...renewed.sections.flatMap((s) => s.blocks)].flatMap((b) => given(b).map((f) => f.id)));
  const missing = wantsYearBefore(a, question, ledger.facts).flatMap((f) => { const step = stepOf(measureOf(f)); return step?.citationIds.includes(f.id) && !step.citationIds.every((id) => now.has(id)) ? [step] : []; });
  if (!missing.length) return renewed;
  const title = 'What changed', at = renewed.sections.findIndex((s) => s.title === title);
  return { ...renewed, sections: at < 0 ? [{ title, blocks: missing }, ...renewed.sections] : renewed.sections.map((s, i) => (i === at ? { ...s, blocks: [...missing, ...s.blocks] } : s)) };
}
const ABOUT_ACCOUNTING = /\b(?:accruals?|accounting|accounts?|red\s+flags?|fraud\w*|manipulat\w*|earnings\s+quality|cook\w*|forensic|asli|sach)\b/i;
/** The accruals ratio means nothing to most readers, so it is said only when the question is about the accounts. */
const withoutAccruals = (a: Answer, ledger: EvidenceLedger): Answer => {
  const out = withBlocks(a, (b) => { const facts = b.citationIds.map((id) => ledger.facts.get(id)); return facts.length && facts.every((f) => f?.metricKeys?.length === 1 && f.metricKeys[0] === 'accruals_ratio') ? [] : [b]; });
  return out.sections.length ? out : a;
};
export function polished(a: Answer, { ledger, question, quick, keepsHeadline }: { ledger: EvidenceLedger; question: string; quick: boolean; /** Otherwise its figures are only said in the sections. */ keepsHeadline: boolean }): Answer {
  const find = companyFinder(ledger.companies.values()), moved = gapsApart(a, ledger, find), apart = keepsHeadline ? withoutHeadlineAgain(moved, ledger, find) : moved;
  return quick && !ABOUT_ACCOUNTING.test(question) ? withoutAccruals(apart, ledger) : apart;
}

/**
 * Each side is told company by company when there are several. "Wipro in favour, Infosys to worry about" is a tip in
 * disguise, so unless every company has both sides nobody's figures are called good or bad.
 */
export function sidesByCompany(a: Answer, ledger: EvidenceLedger): Answer {
  const isSide = (title: string) => title === FOR || title === AGAINST;
  const whose = (b: Block) => { const ids = new Set(b.citationIds.flatMap((id) => ledger.facts.get(id)?.company?.id ?? [...(ledger.passages.get(id)?.companyIds ?? [])])); return ids.size === 1 ? [...ids][0]! : null; };
  const of = (title: string) => new Set(a.sections.filter((s) => s.title === title).flatMap((s) => s.blocks.map(whose))), [good, bad] = [of(FOR), of(AGAINST)], all = new Set([...good, ...bad]);
  if (all.size < 2) return a;
  const nameOf = (id: string | null) => { const c = id && ledger.companies.get(id); return c ? shortName(c) : null; };
  if (all.has(null) || good.size !== all.size || bad.size !== all.size) {
    const neutral = [...Map.groupBy(a.sections.filter((s) => isSide(s.title)).flatMap((s) => s.blocks), whose)].map(([id, blocks]) => ({ title: nameOf(id) ? `${NUMBERS}: ${nameOf(id)}` : NUMBERS, blocks }));
    return { ...a, sections: [...Map.groupBy([...a.sections.filter((s) => !isSide(s.title)), ...neutral], (s) => s.title)].map(([title, same]) => ({ title, blocks: same.flatMap((s) => s.blocks) })) };
  }
  return { ...a, sections: a.sections.flatMap((s) => (isSide(s.title) ? [...Map.groupBy(s.blocks, whose)].map(([id, blocks]) => ({ title: s.title === FOR ? `Evidence that supports ${nameOf(id)}` : `Evidence to worry about at ${nameOf(id)}`, blocks })) : [s])) };
}
/** Whether both sides are really there. Only then are they promised. */
export const hasBothSides = (a: Answer): boolean => a.sections.some((s) => s.title.startsWith('Evidence that supports')) && a.sections.some((s) => s.title.startsWith(AGAINST));

/** Why there is no figure, in a sentence for someone who is not an accountant. */
export function whyMissing(reason: string | null | undefined): string | null {
  const needs = /^Not enough data\. Missing: (.+?)\.?$/.exec(reason ?? '')?.[1];
  return needs ? `It needs ${needs.replace(/, ([^,]+)$/, ' and $1')}, which the data we read does not have.` : reason?.trim() ? reason.trim() : null;
}
/** The reason stands once beside each note about a figure we looked up and do not have. */
export function withReasons(gaps: readonly string[], ledger: Pick<EvidenceLedger, 'facts' | 'companies'>): string[] {
  const find = companyFinder(ledger.companies.values()), said = new Set<string>();
  return gaps.map((g) => {
    if (!g.startsWith('Not in the sources we have:')) return g;
    const lacks = clausesOf(g, find), why = [...new Set([...ledger.facts.values()].flatMap((f) => (f.value === null && f.company && lacks.some((c) => c.who.length > 0 && isIt(c, f)) ? whyMissing(f.reason) ?? [] : [])))];
    if (why.length !== 1 || said.has(why[0]!)) return g;
    said.add(why[0]!);
    return `${g} ${why[0]}`;
  });
}

/** Every company's figure of one year, in order: "Net NPA in the year to 31 March 2026, lowest first: HDFC Bank 0.38%, ...". */
function placesOf(key: string, year: string, ledger: EvidenceLedger): Block | null {
  const mine = [...ledger.facts.values()].filter((f) => countable(f) && f.metricKeys![0] === key && f.periodType === 'ANNUAL' && f.periodEnd!.startsWith(year));
  // Rupees and dollars have no order together.
  if (mine.length < 3 || new Set(mine.map((f) => f.currency ?? f.unit)).size > 1) return null;
  const low = lowerFirst(key), order = mine.sort((x, y) => (low ? x.value! - y.value! : y.value! - x.value!)), ends = new Set(mine.map((f) => f.periodEnd!.slice(0, 10))), label = labelOf(key);
  return { text: `${label.charAt(0).toUpperCase()}${label.slice(1)} in ${ends.size === 1 ? `the year to ${longDate([...ends][0]!)}` : year}, ${low ? 'lowest' : 'highest'} first: ${order.map((f) => `${shortName(f.company!)} ${displayValue(f.value, f.unit, f.currency)}`).join(', ')}.`, citationIds: order.map((f) => f.id) };
}
/** A comparison of many names its year, and lists every place in place of only the first and the last. */
export function withAllPlaces(a: Answer, keys: readonly string[], ledger: EvidenceLedger): Answer {
  const cited = (ids: readonly string[]) => ids.flatMap((id) => ledger.facts.get(id) ?? []);
  const lists = keys.slice(0, 4).flatMap((key) => {
    const year = cited([a.headlineCitationIds, ...a.sections.flatMap((s) => s.blocks.map((b) => b.citationIds))].flat()).find((f) => f.metricKeys?.[0] === key && f.value !== null)?.periodEnd?.slice(0, 4), list = year ? placesOf(key, year, ledger) : null;
    // That they stand in order is our own doing. The rest is checked like any other sentence.
    return list && !checkText({ where: '', ...list, text: list.text.replace(/, (?:lowest|highest) first:/, ':'), requireCitation: true, title: NUMBERS }, ledger).length ? [list] : [];
  });
  if (!lists.length) return a;
  // A bank that stands beside the order is told once, with the reason.
  const listed = new Set(lists.flatMap((l) => l.citationIds)), find = companyFinder(ledger.companies.values()), years = new Set(cited([...listed]).map((f) => `${f.metricKeys![0]} ${f.periodEnd!.slice(0, 4)}`));
  const beside = [...ledger.facts.values()].filter((f) => f.unlike && f.value !== null && !f.derived && f.company && f.metricKeys?.length === 1 && f.periodType === 'ANNUAL' && years.has(`${f.metricKeys[0]} ${f.periodEnd?.slice(0, 4)}`)), told = new Set([...listed, ...beside.map((f) => f.id)]);
  const again = (b: Block, s: string) => { const facts = cited(b.citationIds).filter((f) => f.value !== null && gives(s, f, find)); return facts.length > 0 && facts.every((f) => told.has(f.id)); };
  for (const f of beside) { const list = lists.find((l) => cited(l.citationIds)[0]!.metricKeys![0] === f.metricKeys![0])!; list.text = `${list.text} ${shortName(f.company!)}, at ${displayValue(f.value, f.unit, f.currency)}, is not in this order, because ${f.unlike}.`; list.citationIds = [...list.citationIds, f.id]; }
  const rest = withBlocks({ ...a, gaps: a.gaps.filter((g) => !(beside.length && /\bbeside the order and not in it, because\b/.test(g))) }, (b, title) => (title.startsWith(NUMBERS) ? (b.citationIds.every((id) => told.has(id)) ? [] : onlyThe(b, (s) => !again(b, s))) : [b])), at = rest.sections.findIndex((s) => s.title === NUMBERS);
  const sections = at < 0 ? [{ title: NUMBERS, blocks: lists }, ...rest.sections] : rest.sections.map((s, i) => (i === at ? { ...s, blocks: [...lists, ...s.blocks] } : s));
  const ends = new Set(cited(a.headlineCitationIds).map((f) => f.periodEnd?.slice(0, 10)));
  return { ...rest, sections, ...(ends.size === 1 && !/\b20\d\d\b/.test(a.headline) ? { headline: `In the year to ${longDate([...ends][0]!)}, ${a.headline}` } : {}) };
}

/** "YoY" is accountants' shorthand. */
const plainly = (text: string) => text.replace(/\s*\(YoY\)/g, '').replace(/\bYoY\b/g, 'on a year earlier');
export const inPlainWords = (a: Answer): Answer => ({ ...a, headline: plainly(a.headline), sections: a.sections.map((s) => ({ ...s, blocks: s.blocks.map((b) => ({ ...b, text: b.citationIds.length ? plainly(b.text) : b.text })) })), gaps: a.gaps.map(plainly), followUps: a.followUps.map(plainly) });
