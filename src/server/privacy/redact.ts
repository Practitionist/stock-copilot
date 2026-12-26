import { NEUTRAL_HEADLINE, quotationsIn } from '../ai/validation/answer.ts';
import { CODE_GAPS, DEFAULT_TITLE, SECTION_TITLES } from '../ai/validation/uncited.ts';
import { DELETED_NOTE, isReframeNote, LENDER_NOTE, WHAT_IF_NOTE } from '../ai/policy/notes.ts';
import { reportsBehind } from '../reports/source.ts';

export const SOURCE_DELETED = 'Source deleted';
export interface DeletedSource { filingId: string; title: string; text: string }
/** What saved citations name once their document is gone. */
export const GONE = 'deleted';
/** For answers whose document was deleted before every sentence that rests on it was removed: the citations still say which those are. */
export const LEFTOVER: DeletedSource = { filingId: GONE, title: '', text: '' };
export interface Options { /** The document was given to whoever wrote this, also when it is not cited. */ used?: boolean; /** Collects every text that is taken out, so that copies of it can be found elsewhere. */ removed?: Set<string> }

/** Lower case, plain quotes, single spaces: how a quote is compared with the document. */
const flat = (s: string) => s.normalize('NFKC').replace(/[“”„″«»]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const QUOTED = /(["“„”])([^"“„”]{2,1500})(["”“])/g;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const OPENINGS = new Set<string>([DEFAULT_TITLE, ...SECTION_TITLES]), OUR_NOTES = new Set<string>([LENDER_NOTE, WHAT_IF_NOTE, ...Object.values(CODE_GAPS)]);
/** A title from our list says nothing about a document. Any other may: "Margin, period to March: within the range". */
const plainTitle = (title: string) => (OPENINGS.has(title) ? title : title.split(/\s*[:–—]\s*/).find((t) => OPENINGS.has(t)) ?? DEFAULT_TITLE);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

/**
 * Takes a deleted document out of saved JSON: its citations, title, quotations and figures, and every sentence that rests on
 * it, in whatever words and also when another source is cited beside it. Sentences that rest on other sources only stay.
 */
export function redactSource<T>(value: T, source: DeletedSource, { used = false, removed = new Set() }: Options = {}): T {
  // Its sources that went earlier count as well, in case what rested on those was never taken out.
  const document = flat(source.text), ids = new Set([source.filingId, GONE]);
  const quotes = new Set<string>();
  const collect = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(collect);
    else if (isRecord(v)) { if (v.filingId === source.filingId && typeof v.quote === 'string' && v.quote.length >= 3) quotes.add(v.quote); Object.values(v).forEach(collect); }
  };
  collect(value);
  const fromDocument = (q: string) => { const f = flat(q).replace(/^[.…\s]+|[.…\s]+$/g, ''); return f.length > 0 && document.includes(f); };
  const cleanText = (text: string) => {
    let out = text;
    for (const q of quotes) out = out.replaceAll(q, SOURCE_DELETED);
    if (source.title.trim().length >= 3) out = out.replaceAll(source.title, 'Deleted document');
    // Only quotations of three words or more, as in the validator: a quoted single term says nothing about the document.
    return out.replace(QUOTED, (whole, open: string, inner: string, close: string) => (quotationsIn(`"${inner}"`).length && fromDocument(inner) ? `${open}${SOURCE_DELETED}${close}` : whole));
  };
  const isFigure = (v: unknown): boolean => isRecord(v) && reportsBehind(String((isRecord(v.provenance) ? v.provenance.source : v.source) ?? '')).some((id) => ids.has(id));
  const figures = new Set<unknown>();
  const collectFigures = (v: unknown): void => { if (isRecord(v) && isFigure(v) && 'id' in v) figures.add(v.id); if (Array.isArray(v)) v.forEach(collectFigures); else if (isRecord(v)) Object.values(v).forEach(collectFigures); };
  collectFigures(value);
  const isGone = (c: unknown): boolean => isFigure(c) || (isRecord(c) && c.type === 'passage' && ids.has(String(c.filingId)));
  const restsOn = (ids: unknown) => Array.isArray(ids) && ids.some((id) => figures.has(id));
  const take = (text: unknown, /** Our own code wrote it, so it is in answers about other documents too and says nothing of this one. */ ours = false) => { if (typeof text === 'string' && text !== SOURCE_DELETED && !ours) removed.add(text); return SOURCE_DELETED; };
  /** The answer without what rests on these citations. What is said without a source may rest on it too, so that goes as well. */
  const forget = (answer: Record<string, unknown>, gone: ReadonlySet<unknown>, outcome: unknown): Record<string, unknown> => {
    const rests = (ids: unknown) => strings(ids).some((id) => gone.has(id)), unsure = (ids: unknown) => !strings(ids).length, byCode = outcome === 'FACTS_ONLY';
    const lost = outcome !== 'BOARD_EDIT' && outcome !== 'DECLINED' && answer.headline !== NEUTRAL_HEADLINE && (rests(answer.headlineCitationIds) || unsure(answer.headlineCitationIds));
    const sections = (Array.isArray(answer.sections) ? answer.sections : []).filter(isRecord).flatMap((s) => {
      const blocks = (Array.isArray(s.blocks) ? s.blocks : []).filter(isRecord), stays = (b: Record<string, unknown>) => !rests(b.citationIds) && !unsure(b.citationIds);
      for (const b of blocks) if (!stays(b)) take(b.text, byCode && unsure(b.citationIds));
      if (!blocks.some(stays)) return [];
      if (blocks.every(stays)) return [{ ...s, title: plainTitle(String(s.title)) }];
      return [{ ...s, title: plainTitle(String(s.title)), blocks: blocks.flatMap((b, i) => (stays(b) ? [b] : i > 0 && !stays(blocks[i - 1]) ? [] : [{ text: SOURCE_DELETED, citationIds: [] }])) }];
    });
    const notes = strings(answer.gaps), reason = outcome === 'FACTS_ONLY' ? notes.find((g) => !isReframeNote(g) && !OUR_NOTES.has(g) && g !== DELETED_NOTE) : undefined;
    return {
      ...answer, ...(lost ? { headline: take(answer.headline, byCode), headlineCitationIds: [] } : {}), sections, followUps: [],
      gaps: [...notes.filter((g) => isReframeNote(g) || OUR_NOTES.has(g) || g === reason), DELETED_NOTE],
    };
  };
  const walk = (given: unknown): unknown => {
    if (typeof given === 'string') return cleanText(given);
    if (Array.isArray(given)) return given.map(walk);
    if (!isRecord(given)) return given;
    let v = given;
    if (isFigure(v)) {
      const gone = 'your-report:deleted';
      // A cited figure and an audit entry keep their shape, so that the answer still opens.
      // The stored figures it rested on are the document's own numbers.
      const kept = { ...v };
      delete kept.basis;
      return isRecord(v.provenance) ? { ...kept, label: 'Figure from a deleted document', display: SOURCE_DELETED, provenance: { ...v.provenance, source: gone } } : { ...kept, label: 'Figure from a deleted document', value: null, source: gone };
    }
    if (Array.isArray(v.citations) && isRecord(v.answer)) {
      const gone = new Set(v.citations.filter(isRecord).filter(isGone).map((c) => c.id));
      if (used || gone.size) v = { ...v, answer: forget(v.answer, gone, v.outcome) };
    }
    // A note on a board. Its heading may say what the note says.
    if (typeof v.text === 'string' && Array.isArray(v.citations) && v.citations.some(isGone)) { v = { ...v, text: take(v.text), citations: [] }; delete v.title; }
    if (typeof v.text === 'string' && restsOn(v.citationIds)) v = { ...v, text: take(v.text) };
    if (typeof v.headline === 'string' && restsOn(v.headlineCitationIds)) v = { ...v, headline: take(v.headline) };
    if (v.filingId === source.filingId) {
      // A citation keeps its shape so the answer still opens. An audit entry keeps only its place in the list.
      if (v.type === 'passage') {
        const kept = { ...v };
        // The words around the quote, and the other marked parts, are the document's too. So is the link it came from.
        delete kept.context;
        delete kept.marks;
        return { ...kept, filingId: GONE, filingTitle: 'Deleted document', page: null, section: null, quote: SOURCE_DELETED, ...(isRecord(v.provenance) ? { provenance: { ...v.provenance, sourceUrl: null, asOf: 'unknown' } } : {}) };
      }
      return { ...('id' in v ? { id: v.id } : {}), deleted: true };
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  };
  return walk(value) as T;
}

/** Whole texts that were taken out, and their longer sentences, for finding copies that carry no source: a thesis begun from an answer, a note somebody pasted. */
export function copiesOf(removed: ReadonlySet<string>): string[] {
  return [...new Set([...removed].flatMap((t) => [t.trim(), ...t.split(/(?<=[.!?]["”’)]*)\s+/).map((x) => x.trim())]))].filter((t) => t.length >= 25 && t.split(/\s+/).length >= 5).sort((a, b) => b.length - a.length);
}
export function withoutCopies<T>(value: T, copies: readonly string[]): T {
  if (typeof value === 'string') return copies.reduce((t: string, c) => t.replaceAll(c, SOURCE_DELETED), value) as T;
  if (Array.isArray(value)) return value.map((v) => withoutCopies(v, copies)) as T;
  return isRecord(value) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutCopies(v, copies)])) as T : value;
}
