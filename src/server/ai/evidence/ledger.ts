import type { Citation, FigureRef, InstrumentRef, MetricPoint, Passage, Provenance, StatedNote } from '../../../contracts/index.ts';
import { METRIC_BY_KEY, type MetricUnit } from '../../../contracts/metrics.ts';
import type { EvidenceIndex, EvidencePassage } from '../validation/answer.ts';
import { quotationsIn } from '../validation/answer.ts';
import type { Fact, FactUnit } from '../validation/factsheet.ts';
import { cautionsIn, usedBy, type Used } from '../../finance/comparable.ts';
import { extractNumbers } from '../validation/grounding.ts';
import { speakerOf } from '../../filings/read/speakers.ts';
import { DOCUMENT_TYPE_NAMES, type DocumentType } from '../../../contracts/document.ts';
import { displayValue, longDate, periodLabel, type Currency } from './format.ts';
import { contextOf, locate, pieces } from './sentences.ts';
import { fence, safeLabel, sanitiseDocument } from './untrusted.ts';

const UNIT: Record<MetricUnit, FactUnit> = { percent: 'percent', ratio: 'ratio', currency: 'currency', score: 'score', days: 'count', count: 'count' };
const PASSAGE_CHARS = 1600;

export const companyOf = (i: InstrumentRef): NonNullable<Fact['company']> => ({ id: i.id, name: safeLabel(i.name, 60), country: i.country });

export interface FactInput { dedupe: string; label: string; value: number | null; unit: FactUnit; currency?: Currency; formulaVersion: string | null; provenance: Provenance; reason?: string | null; periodEnd?: string; basis?: readonly FigureRef[]; about?: Pick<Fact, 'unlike' | 'metricKeys' | 'derived' | 'periodType' | 'company'>; /** Why it cannot be compared with earlier years. */ caution?: string | null; stated?: StatedNote; /** The yearly figures it is, or was worked out from. */ uses?: readonly LedgerUse[] }
/** A yearly figure behind a fact, with whose it is. */
type LedgerUse = Used & { measure: string; company: string }
interface StoredFact extends Fact { formulaVersion: string | null; provenance: Provenance; reason: string | null; periodEnd: string | null; basis: readonly FigureRef[]; caution: string | null; uses: readonly LedgerUse[]; /** Set when the company printed the figure itself. */ stated: StatedNote | null }
interface StoredPassage extends EvidencePassage { passage: Passage; provenance: Provenance }

/**
 * Everything the model was shown in one run. Only the ledger hands out ids, so a citation can only
 * point at something our own code fetched, and the validator checks against exactly what was shown.
 */
export class EvidenceLedger implements EvidenceIndex {
  readonly facts = new Map<string, StoredFact>();
  readonly passages = new Map<string, StoredPassage>();
  readonly names = new Set<string>();
  /** Changes between two years that our code worked out. */
  readonly changes = new Set<string>();
  /** Every company the run has seen, so that naming the wrong one can be noticed. */
  readonly companies = new Map<string, NonNullable<Fact['company']>>();
  /** The one company the question is about, when there is exactly one. */
  subject: string | null = null;
  /** See EvidenceIndex. */
  aboutDocuments = false;
  /** Companies the user picked or named. An upload that belongs to no company may speak only for these. */
  readonly userCompanies = new Set<string>();
  /** The exact words an answer written by code shows for a passage. The source sheet then shows the same words. */
  private readonly shown = new Map<string, string>();
  injectionsRemoved = 0;
  private readonly seen = new Map<string, string>();

  addCompany(i: InstrumentRef): void {
    this.names.add(safeLabel(i.name, 60));
    this.companies.set(i.id, companyOf(i));
  }

  /** Call once at the start with the companies the user picked, or those found in the question. */
  setUserCompanies(list: readonly InstrumentRef[]): void {
    for (const i of list) { this.addCompany(i); this.userCompanies.add(i.id); }
    this.subject = list.length === 1 ? list[0].id : null;
  }

  addFact(input: FactInput): StoredFact {
    const existing = this.seen.get(`f:${input.dedupe}`);
    if (existing) return this.facts.get(existing)!;
    const id = `f${this.facts.size + 1}`;
    const fact: StoredFact = {
      id, label: input.label, value: input.value !== null && Number.isFinite(input.value) ? input.value : null, unit: input.unit, currency: input.currency,
      source: input.provenance.source, asOf: input.provenance.asOf, formulaVersion: input.formulaVersion, provenance: input.provenance, reason: input.reason ?? null, periodEnd: input.periodEnd ?? null, basis: input.basis ?? [], caution: input.caution ?? null, uses: input.uses ?? [], stated: input.stated ?? null, ...input.about,
    };
    this.facts.set(id, fact);
    this.seen.set(`f:${input.dedupe}`, id);
    return fact;
  }

  addMetric(instrument: InstrumentRef, point: MetricPoint, unlike?: string): StoredFact | null {
    const definition = METRIC_BY_KEY.get(point.key);
    if (!definition) return null;
    this.addCompany(instrument);
    // The accounts' currency, not the share's: a dollar figure cited in rupees would be wrong by a factor of about 80.
    const currency = definition.unit !== 'currency' ? undefined : point.currency === 'INR' || point.currency === 'USD' ? point.currency : null;
    const used = usedBy(point), company = companyOf(instrument);
    return this.addFact({
      dedupe: `${instrument.id}:${point.key}:${point.periodType}:${point.periodEnd}`,
      label: `${safeLabel(instrument.name, 60)}: ${definition.label}, ${periodLabel(point.periodType, point.periodEnd)}`,
      value: point.status === 'OK' && currency !== null ? point.value : null, unit: UNIT[definition.unit], currency: currency ?? undefined,
      about: { unlike: unlike ?? point.stated?.unlike ?? null, metricKeys: [point.key], periodType: point.periodType, company: companyOf(instrument) },
      ...(point.value === null ? {} : { basis: [{ instrumentId: instrument.id, metricKey: point.key, periodType: point.periodType, periodEnd: point.periodEnd.slice(0, 10), value: point.value }] }),
      periodEnd: point.periodEnd, formulaVersion: point.formulaVersion, caution: point.caution ?? null, uses: used && currency !== null ? [{ ...used, measure: `${instrument.id}|${point.key}|${point.periodType}`, company: company.name }] : [], stated: point.stated, reason: point.reason ?? (currency === null ? 'The currency of this amount is not known' : point.status === 'OK' ? null : 'Not reported'),
      provenance: point.provenance ?? { source: 'computed', sourceUrl: null, asOf: point.periodEnd, licence: 'PUBLIC' },
    });
  }

  /** The company of a person's document that is not in our list. It is told apart from others by its name. */
  private unlisted(name: string): string { return this.nameCompany(`own:${name.toLowerCase()}`, name); }
  /** A company we have nothing of but its name. */
  nameCompany(id: string, name: string): string {
    if (!this.companies.has(id)) { this.names.add(safeLabel(name, 60)); this.companies.set(id, { id, name: safeLabel(name, 60), country: 'IN' }); }
    return id;
  }

  /** Null when nothing readable is left after cleaning. */
  addPassage(p: Passage): StoredPassage | null {
    const existing = this.seen.get(`p:${p.chunkId}`);
    if (existing) return this.passages.get(existing)!;
    const clean = sanitiseDocument(p.text);
    this.injectionsRemoved += clean.removed;
    const text = clean.text.length > PASSAGE_CHARS ? clean.text.slice(0, clean.text.lastIndexOf(' ', PASSAGE_CHARS) + 1 || PASSAGE_CHARS).trimEnd() : clean.text;
    if (text.replace(/\[[^\]]*\]/g, '').trim().length < 10) return null;
    const id = `p${this.passages.size + 1}`;
    const stored: StoredPassage = {
      id, text, passage: p, about: p.filing.isUpload ? aboutUpload(p) : p.filing.title, companyIds: p.instrumentId ? new Set([p.instrumentId]) : p.filing.companyName ? new Set([this.unlisted(p.filing.companyName)]) : this.userCompanies,
      ...(p.filing.type === 'TRANSCRIPT' ? { speaker: speakerOf(p.section) } : {}),
      provenance: { source: p.source, sourceUrl: p.filing.sourceUrl, asOf: p.filing.filedAt ?? p.filing.periodEnd ?? 'unknown', licence: licenceOf(p.licence) },
    };
    this.passages.set(id, stored);
    this.seen.set(`p:${p.chunkId}`, id);
    return stored;
  }

  /** Call when an answer shows `quote` for this passage. It must be an exact part of the stored text. */
  showQuote(id: string, quote: string): void {
    if (this.passages.get(id)?.text.includes(quote)) this.shown.set(id, quote);
  }

  factLine = (f: Fact & { reason?: string | null; caution?: string | null }) =>
    `${f.id} | ${f.label} | ${displayValue(f.value, f.unit, f.currency)}${f.value === null && f.reason ? ` (${f.reason})` : ''} | as of ${f.asOf.slice(0, 10)}${f.caution && f.value !== null ? ` | NOTE: ${f.caution}` : ''}`;
  passageBlock = (p: StoredPassage) =>
    fence(p.id, { document: p.passage.filing.title, ...(p.passage.filing.isUpload ? { period_to: p.passage.filing.periodEnd } : {}), page: p.passage.page, section: p.passage.section }, p.text);

  /** What the writer sees. Pass ids to limit it to evidence that was actually used. */
  render(ids?: ReadonlySet<string>): string {
    const facts = [...this.facts.values()].filter((f) => !ids || ids.has(f.id)).map(this.factLine);
    const passages = [...this.passages.values()].filter((p) => !ids || ids.has(p.id)).map(this.passageBlock);
    return `FACTS (id | what | value | date)\n${facts.join('\n') || 'none'}\n\nPASSAGES\n${passages.join('\n') || 'none'}`;
  }

  /** Citations for the ids an answer uses. Each quote is the part of the passage the answer shows or relies on, with a little context around it. */
  citations(uses: readonly { text: string; citationIds: readonly string[] }[]): Citation[] {
    const texts = new Map<string, string[]>();
    for (const use of uses) for (const id of use.citationIds) texts.set(id, [...(texts.get(id) ?? []), use.text]);
    return [...texts].flatMap(([id, claims]): Citation[] => {
      const f = this.facts.get(id);
      if (f) return [{ type: 'fact', id, label: f.label, display: displayValue(f.value, f.unit, f.currency), formulaVersion: f.formulaVersion, provenance: f.provenance, ...(f.basis.length ? { basis: [...f.basis] } : {}) }];
      const p = this.passages.get(id);
      if (!p) return [];
      const quotes = this.shown.has(id) ? [this.shown.get(id)!] : passagesUsed(p.text, claims);
      const context = contextOf(p.text, quotes.map((q) => ({ from: p.text.indexOf(q), to: p.text.indexOf(q) + q.length })));
      return [{ type: 'passage', id, filingId: p.passage.filing.id, filingTitle: p.passage.filing.title, page: p.passage.page, section: p.passage.section, quote: quotes[0], ...(context && context !== quotes[0] ? { context } : {}), ...(quotes.length > 1 ? { marks: quotes } : {}), provenance: p.provenance }];
    });
  }

  /** What has to be said when these facts are used together. What was worked out from two years compares them, however many steps ago. */
  cautionsFor(ids: Iterable<string>): string[] {
    const uses = [...new Set(ids)].flatMap((id) => this.facts.get(id)?.uses ?? []), whose = Map.groupBy(uses, (u) => u.company);
    return [...whose].flatMap(([name, own]) => cautionsIn(own).map((c) => (whose.size > 1 ? `${name}: ${c[0].toLowerCase()}${c.slice(1)}` : c)));
  }

  /** For the audit record: ids and labels, not whole documents. */
  toAudit(): AuditEvidence {
    return {
      facts: [...this.facts.values()].map((f) => ({ id: f.id, label: f.label, value: f.value, unit: f.unit, asOf: f.asOf, source: f.source, formulaVersion: f.formulaVersion, metricKeys: f.metricKeys, derived: f.derived, periodEnd: f.periodEnd, periodType: f.periodType, company: f.company })),
      passages: [...this.passages.values()].map((p) => ({ id: p.id, chunkId: p.passage.chunkId, filingId: p.passage.filing.id, instrumentId: p.passage.instrumentId, ...(p.passage.filing.isUpload ? { own: true as const } : {}) })),
      injectionsRemoved: this.injectionsRemoved, ...(this.changes.size ? { changes: [...this.changes] } : {}),
    };
  }
}
export interface AuditEvidence {
  facts: ({ id: string; label: string; value: number | null; unit: string; asOf: string; source: string; formulaVersion: string | null } & Pick<Fact, 'metricKeys' | 'derived' | 'periodEnd' | 'periodType' | 'company'>)[];
  passages: { id: string; chunkId: string; filingId: string; instrumentId: string | null; /** The person's own document. */ own?: true }[];
  injectionsRemoved: number;
  /** Pairs of facts whose change our code worked out. */ changes?: string[];
}

/** The words an answer needs to speak about a document at all: its kind, its pages and the people in it. */
const aboutUpload = ({ filing, section }: Passage) => `${filing.title}. ${DOCUMENT_TYPE_NAMES[filing.type as DocumentType] ?? ''} document, page, table, slide, section, line. ${[filing.periodEnd, filing.filedAt].flatMap((d) => (d ? [longDate(d)] : [])).join(' ')} ${section ?? ''} ${filing.type === 'TRANSCRIPT' ? 'On the call the speaker, an analyst or management asked, answered, replied, mentioned, commented, discussed, repeated, wants, wishes, hopes, aims, works towards a goal, could.' : ''}`;

const LICENCES = ['PUBLIC', 'COMMERCIAL', 'UNLICENSED', 'USER', 'TEST'] as const;
/** An unknown licence is treated as unlicensed, never as public. */
const licenceOf = (v: string): Provenance['licence'] => LICENCES.find((l) => l === v) ?? 'UNLICENSED';

const EXCERPT_CHARS = 420;
const MAX_MARKS = 8;
const COMMON_WORD = /^(?:about|after|also|been|company|from|have|into|more|than|that|their|there|these|they|this|were|which|with|year|years)$/;
const wordsOf = (s: string) => new Set((s.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !COMMON_WORD.test(w)));

/** The exact parts of a passage that these claims rest on: their quotations, else the sentence that holds their numbers or words. */
export function passagesUsed(text: string, claims: readonly string[]): string[] {
  const all = pieces(text);
  const found = claims.flatMap((claim): string[] => {
    const quoted = quotationsIn(claim).flatMap((q) => { const at = locate(text, q); return at ? [text.slice(at.from, at.to)] : []; });
    const numbers = extractNumbers(claim).filter((n) => n.context === 'value').map((n) => n.digits), words = wordsOf(claim);
    const shared = (t: string) => { const own = wordsOf(t); return [...words].filter((w) => own.has(w)).length; };
    // A sentence about the top customer, the top five and the top ten rests on three lines, and all are marked.
    const rest = (have: string[]) => numbers.filter((n) => !have.some((t) => holds(t, n))).flatMap((n) => { const at = all.filter((p) => holds(p.text, n)); return at.length ? [short(at.reduce((x, y) => (shared(y.text) > shared(x.text) ? y : x)).text)] : []; });
    if (quoted.length) return [...quoted, ...rest(quoted)];
    const best = all.map((p) => ({ p, score: 10 * numbers.filter((n) => p.text.includes(n)).length + shared(p.text) })).reduce<{ p: { text: string } | null; score: number }>((x, y) => (y.score > x.score ? y : x), { p: null, score: 0 });
    return best.p ? [short(best.p.text), ...rest([best.p.text])] : [];
  });
  const unique = [...new Set(found)];
  // Nothing matches: the start of the passage, so there is always something to read.
  return unique.length ? unique.slice(0, MAX_MARKS) : [short(all[0]?.text ?? text)];
}
/** The number itself, not a part of a longer one. */
const holds = (text: string, digits: string) => new RegExp(`(?<![\\d.,])${digits.replace(/\./g, '\\.')}(?!\\d|[.,]\\d)`).test(text);
const short = (s: string) => (s.length <= EXCERPT_CHARS ? s : s.slice(0, s.lastIndexOf(' ', EXCERPT_CHARS)));

export const quoteLabel = (p: Passage) => `${safeLabel(p.filing.title, 80)}${p.filing.filedAt ? `, filed ${longDate(p.filing.filedAt)}` : ''}`;
