import type { DocumentType } from '../../../contracts/document.ts';
import type { About, Due, SaidIn, SaidQuote, SaidReason, SaidResult, SaidRow } from '../../../contracts/said.ts';
import { measureName } from './words.ts';

/**
 * Sets what was said against what was reported for that very period. A result needs the same measure, part of the company,
 * basis and comparison, each stated for the figure itself or confirmed by a second sentence with the same figure. Pure.
 */
export interface SaidDocument { id: string; title: string; sourceUrl: string | null; type: DocumentType; periodEnd: string | null; date: string | null; said: SaidIn; /** Its sentences that have all of these words. */ mentions?: (words: readonly string[]) => SaidIn['remarks'] }
interface Options { today: string; /** The month the company's year ends in. Null when not known: "Q2" and "FY27" then name no date. */ yearEnds: number | null; /** The currency of its accounts. */ home: '₹' | '$' }

const endOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
const addMonths = (day: string, n: number) => endOf(Number(day.slice(0, 4)), Number(day.slice(5, 7)) + n);
const isQuarterEnd = (day: string, yearEnds: number | null) => day === addMonths(day, 0) && (yearEnds === null || (Number(day.slice(5, 7)) - yearEnds + 12) % 3 === 0);
const quarterOf = (day: string, yearEnds: number) => ((Number(day.slice(5, 7)) - yearEnds + 11) % 12 + 1) / 3;
const yearOf = (day: string, yearEnds: number) => Number(day.slice(0, 4)) + (Number(day.slice(5, 7)) > yearEnds ? 1 : 0);

/** The last day of the period a sentence is about, seen from the document it stands in. */
export function dueDate(due: Due, doc: string | null, yearEnds: number | null): string | null {
  if (due.kind === 'DATE') return due.date ?? null;
  if (!doc || !isQuarterEnd(doc, yearEnds)) return null;
  if (due.kind === 'NEXT_QUARTER') return addMonths(doc, 3);
  if (yearEnds === null) return null;
  const year = yearOf(doc, yearEnds), last = quarterOf(doc, yearEnds) === 4;
  if (due.kind === 'YEAR') return endOf(due.year!, yearEnds);
  // Said when a year has just ended, "the full year" can be the old one or the new one.
  if (due.kind === 'THIS_YEAR') return last ? null : endOf(year, yearEnds);
  if (due.kind === 'NEXT_YEAR') return endOf(year + 1, yearEnds);
  if (due.kind !== 'QUARTER') return null;
  const at = (y: number) => addMonths(endOf(y, yearEnds), (due.quarter! - 4) * 3);
  return due.year ? at(due.year) : [at(year), at(year + 1)].find((d) => d > doc) ?? null;
}
const isYear = (due: Due) => ['YEAR', 'THIS_YEAR', 'NEXT_YEAR'].includes(due.kind);

type Target = SaidIn['targets'][number];
type Reported = SaidIn['reported'][number];
export function judge(t: Pick<Target, 'low' | 'high' | 'single' | 'step'>, r: Pick<Reported, 'value' | 'step' | 'text'>): SaidResult | SaidReason {
  if (t.single) return 'ONE_FIGURE';
  // "Flat" is close to nothing. How close is not said, so only a wide range is sure to hold it.
  if (r.value === null) return (t.low ?? -Infinity) <= -0.5 && (t.high ?? Infinity) >= 0.5 ? 'WITHIN' : 'FLAT';
  const slack = Math.max(t.step, r.step) / 2, tiny = 1e-9 * Math.max(1, Math.abs(r.value));
  for (const [end, side, result] of [[t.low, 1, 'BELOW'], [t.high, -1, 'ABOVE']] as const) {
    if (end === null) continue;
    const inside = (r.value - end) * side;
    if (inside < -tiny) return -inside < slack - tiny ? 'ROUNDING' : result;
    // A figure rounded more roughly than the range may in truth lie outside it.
    if (inside > tiny && r.step > t.step && inside < r.step / 2 - tiny) return 'ROUNDING';
  }
  return 'WITHIN';
}
const RESULTS = new Set<string>(['WITHIN', 'ABOVE', 'BELOW']);

interface Found { r: Reported; doc: SaidDocument }
type Choice = { found: Found; also: Found | null; reason: SaidReason | null } | { found: null; also: null; reason: SaidReason };
/** The one figure that answers a target, or why there is none. */
function choose(about: About, all: readonly Found[]): Choice {
  const same = all.filter((f) => f.r.about.measure === about.measure && f.r.about.on === about.on);
  const part = (f: Found) => about.part !== null && f.r.about.part === about.part, basis = (f: Found) => f.r.about.basis === about.basis && !f.r.about.basisUnsure, maybe = (f: Found) => f.r.about.basis === about.basis;
  const sure = same.filter((f) => part(f) && basis(f)), figures = (list: readonly Found[]) => new Set(list.map((f) => f.r.text === 'flat' ? 'flat' : String(f.r.value))).size;
  if (figures(sure) > 1) return { found: sure[0], also: null, reason: 'TWO_FIGURES' };
  if (sure.length) return { found: sure[0], also: null, reason: null };
  // One sentence names the part, another the basis, and both give the same figure.
  const pairs = same.filter((f) => part(f) && maybe(f)).flatMap((a) => { const b = same.find((f) => basis(f) && f.r.about.part === '' && f.r.value === a.r.value && f.r.text === a.r.text); return b ? [{ a, b }] : []; });
  if (figures(pairs.map((p) => p.a)) === 1) return { found: pairs[0].a, also: pairs[0].b, reason: null };
  for (const [list, reason] of [[same.filter((f) => part(f) && maybe(f)), 'BASIS_UNCLEAR'], [same.filter(part), 'OTHER_BASIS'], [same.filter(basis), 'OTHER_PART']] as const) if (list.length) return { found: list[0], also: null, reason };
  return { found: null, also: null, reason: 'NOT_REPORTED' };
}

const quote = (doc: SaidDocument, p: SaidIn['remarks'][number]): SaidQuote => ({ filingId: doc.id, title: doc.title, sourceUrl: doc.sourceUrl, page: p.page, who: p.who, date: doc.date, quote: p.quote });
const capital = (s: string) => s.replace(/^it\b/, 'IT').replace(/^\p{Ll}/u, (c) => c.toUpperCase());
const subjectOf = (a: About): string => capital(`${a.part ? `${a.part} ` : ''}${measureName(a.measure)}${a.on === 'LEVEL' ? '' : ' growth'}${a.on === 'QUARTER' ? ' on the quarter before' : a.on === 'YEAR' ? ' on the year before' : ''}${a.basis ? `, ${/^on /.test(a.basis) ? '' : 'in '}${a.basis === 'adjusted' || a.basis === 'organic' ? `${a.basis} terms` : a.basis}` : ''}`);

/** An amount in constant currency is one at the rates of its day. Those words would only contradict what is said beside it. */
const shown = (t: Pick<Target, 'about' | 'unit'>): About => (t.unit !== '%' && /constant/.test(t.about.basis) ? { ...t.about, basis: '' } : t.about);
/** "We expect revenues of $2.57 to $2.63 billion. This translates to -1.5% to +0.5%", after the chief executive gave that percentage for IT services: then the amount is for IT services too. */
function withParts(list: readonly { t: Target; due: string | null }[]): { t: Target; due: string | null }[] {
  return list.map((x) => {
    if (x.t.about.part !== '' || x.t.about.on !== 'LEVEL' || !x.due) return x;
    const near = list.find((o) => o.due === x.due && o.t.about.measure === x.t.about.measure && o.t.about.on !== 'LEVEL' && o.t.about.part === '' && o.t.page === x.t.page && o.t.who === x.t.who);
    const parts = new Set(near ? list.flatMap((o) => (o.due === x.due && o.t.about.part && o.t.about.measure === near.t.about.measure && o.t.about.on === near.t.about.on && o.t.low === near.t.low && o.t.high === near.t.high ? [o.t.about.part] : [])) : []);
    return parts.size === 1 ? { ...x, t: { ...x.t, about: { ...x.t.about, part: [...parts][0] } } } : x;
  });
}

/** The same promise twice in one document: the chief executive names the range, the finance chief also the part it is for. */
function joined(list: readonly { t: Target; due: string | null }[]): { t: Target; due: string | null }[] {
  const out: { t: Target; due: string | null }[] = [];
  for (const x of list) {
    const twin = out.findIndex((o) => o.due === x.due && o.t.about.measure === x.t.about.measure && o.t.about.on === x.t.about.on && o.t.low === x.t.low && o.t.high === x.t.high && o.t.unit === x.t.unit && (o.t.about.part === x.t.about.part || !o.t.about.part || !x.t.about.part) && (o.t.about.basis === x.t.about.basis || !o.t.about.basis || !x.t.about.basis));
    if (twin < 0) { out.push(x); continue; }
    const full = (t: Target) => Number(Boolean(t.about.part)) + Number(Boolean(t.about.basis));
    if (full(x.t) > full(out[twin].t)) out[twin] = x;
  }
  return out;
}

/** Said once in full and once in rounder figures, it is one range. */
const sameRange = (a: Target, b: Target): boolean => { const near = (x: number | null, y: number | null) => (x === null || y === null ? x === y : Math.abs(x - y) <= Math.max(a.step, b.step) / 2 + 1e-9 * Math.abs(x)); return a.single === b.single && near(a.low, b.low) && near(a.high, b.high); };

export function compareSaid(given: readonly SaidDocument[], { today, yearEnds, home }: Options): SaidRow[] {
  const when = (d: SaidDocument) => d.periodEnd ?? d.date ?? '', docs = [...given].filter((d) => when(d)).sort((a, b) => when(a).localeCompare(when(b)) || (a.date ?? '').localeCompare(b.date ?? ''));
  if (new Set(docs.map(when)).size < 2) return [];
  const last = when(docs.at(-1)!);
  /** What the documents report for the period that ends on this day. */
  const reportedFor = (due: string, year: boolean): Found[] => docs.filter((d) => d.periodEnd === due).flatMap((doc) => doc.said.reported.filter((r) => (r.period === 'YEAR') === year && (yearEnds === null ? r.quarter === null && r.year === null : (r.quarter === null || r.quarter === quarterOf(due, yearEnds)) && (r.year === null || r.year === yearOf(due, yearEnds)))).map((r) => ({ r, doc })));
  const absent = (due: string): SaidReason => (due >= today ? 'NOT_OVER' : 'NO_DOCUMENT');

  const family = (measure: string, key: string) => key === measure || (/margin/.test(key) && measure === 'margin');
  /** The first figure of each later document on the same subject. Shown, never judged. */
  const laterFigures = (doc: SaidDocument, measure: string): SaidQuote[] => docs.filter((d) => when(d) > when(doc)).flatMap((d) => { const r = d.said.reported.find((x) => family(measure, x.about.measure) && x.period === 'QUARTER' && (measure !== 'revenue' || x.about.on !== 'LEVEL')); return r ? [quote(d, r)] : []; }).slice(0, 3);

  const groups = new Map<string, { doc: SaidDocument; t: Target; due: string | null }[]>();
  for (const doc of docs) for (const { t, due } of joined(withParts(doc.said.targets.map((x) => ({ t: x, due: dueDate(x.due, doc.periodEnd, yearEnds) }))))) {
    // About a time that was over when it was said, or said in the newest document: nothing can follow yet, unless it changes an older target.
    if (due && due <= when(doc)) continue;
    const key = [t.about.measure, t.about.part, t.about.on, t.about.basis, due ?? t.text, t.unit].join('|');
    groups.set(key, [...(groups.get(key) ?? []), { doc, t, due }]);
  }
  const figures = [...groups.values()].filter((g) => when(g[0].doc) < last || g[0].due !== null).map((group): SaidRow => {
    const { t: first, due } = group[0], chain = group.filter((g, i) => i === 0 || !sameRange(g.t, group[i - 1].t));
    const covered = due !== null && docs.some((d) => d.periodEnd === due), found0: Choice = !due ? { found: null, also: null, reason: 'NO_DATE' } : first.about.on === 'UNKNOWN' ? { found: null, also: null, reason: 'UNCLEAR' } : !covered ? { found: null, also: null, reason: absent(due) } : choose(first.about, reportedFor(due, isYear(first.due)));
    // An amount at one exchange rate says nothing about an amount at another.
    const without = docs.filter((d) => group.some((g) => when(g.doc) === when(d))).flatMap((d) => d.said.leavesOut.map((p) => quote(d, p)));
    const rates = first.unit !== '%' && (first.unit !== home || /constant/.test(first.about.basis)), choice: Choice = found0.found && (rates || without.length) ? { ...found0, also: rates ? null : found0.also, reason: rates ? 'EXCHANGE' : 'LEAVES_OUT' } : found0;
    const verdicts = chain.map((g) => (choice.found && !choice.reason ? judge(g.t, choice.found.r) : null)), why = verdicts.find((v) => v && !RESULTS.has(v)) as SaidReason | undefined;
    const { found, also } = choice;
    return {
      measure: first.about.measure, subject: subjectOf(shown(first)), kind: 'FIGURE', due,
      targets: chain.map((g, i) => ({ ...quote(g.doc, g.t), range: g.t.text, result: verdicts[i] && RESULTS.has(verdicts[i]) ? (verdicts[i] as SaidResult) : null })),
      reported: found && { ...quote(found.doc, found.r), figure: found.r.text, also: also && quote(also.doc, also.r) },
      // What the company itself says about that guidance, such as a purchase that was only half counted in it.
      later: found && without.length ? without.slice(0, 2) : found && first.about.measure === 'revenue' ? docs.filter((d) => d.periodEnd === due).flatMap((d) => d.said.remarks.map((r) => quote(d, r))).slice(0, 2) : !due ? laterFigures(group[0].doc, first.about.measure) : [], reason: choice.reason ?? why ?? null,
    };
  });

  const directions = [...new Set(docs.flatMap((d) => d.said.directions.map((x) => x.measure)))].flatMap((measure): SaidRow[] => {
    const doc = docs.find((d) => d.said.directions.some((x) => x.measure === measure))!, after = docs.filter((d) => when(d) > when(doc));
    if (!after.length) return [];
    const later = after.flatMap((d) => [d.said.reported.find((r) => family(measure, r.about.measure) && r.period === 'QUARTER' && (measure !== 'revenue' || r.about.on !== 'LEVEL')), d.said.directions.find((x) => x.measure === measure)].flatMap((p) => (p ? [quote(d, p)] : [])));
    return [{ measure, subject: capital(measureName(measure)), kind: 'DIRECTION', due: null, targets: [{ ...quote(doc, doc.said.directions.find((x) => x.measure === measure)!), range: null, result: null }], reported: null, later: later.slice(0, 4), reason: later.length ? 'DIRECTION' : 'NOT_REPORTED' }];
  });

  const events = docs.flatMap((doc) => doc.said.events.map((e) => ({ doc, e, due: dueDate(e.due, doc.periodEnd, yearEnds) }))).filter((x, i, all) => x.due && x.due > when(x.doc) && all.findIndex((y) => y.e.words.join() === x.e.words.join()) === i && when(x.doc) < last).map(({ doc, e, due }): SaidRow => {
    const later = docs.filter((d) => when(d) > when(doc)).flatMap((d) => (d.mentions?.(e.words) ?? []).map((m) => quote(d, m))).slice(0, 3);
    return { measure: null, subject: capital(e.words.join(' ')), kind: 'EVENT', due, targets: [{ ...quote(doc, e), range: null, result: null }], reported: null, later, reason: later.length ? 'EVENT' : due! >= today ? 'NOT_OVER' : last >= due! ? 'EVENT_SILENT' : 'NO_DOCUMENT' };
  });
  const rank = (r: SaidRow) => (r.targets.some((t) => t.result) ? 0 : r.reported ? 1 : r.kind === 'EVENT' ? 3 : r.kind === 'DIRECTION' ? 4 : 2);
  return [...figures, ...events, ...directions].sort((a, b) => rank(a) - rank(b));
}
