import { quotationsIn } from '../ai/validation/answer.ts';
import { BOTH_FIGURES } from '../../contracts/said.ts';
import { reportsBehind } from '../reports/source.ts';

export const SOURCE_DELETED = 'Source deleted';
export interface DeletedSource { filingId: string; title: string; text: string }

/** Lower case, plain quotes, single spaces: how a quote is compared with the document. */
const flat = (s: string) => s.normalize('NFKC').replace(/[“”„″«»]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const QUOTED = /(["“„”])([^"“„”]{2,1500})(["”“])/g;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Takes everything that came word for word from a deleted document out of saved JSON: its citations, its title,
 * and quotations in the prose. Conclusions in the model's own words stay. Quotes from other sources are not touched.
 * Figures read from the document go as well, and so does every sentence that rests on one of them.
 */
export function redactSource<T>(value: T, source: DeletedSource): T {
  const document = flat(source.text);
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
  const isFigure = (v: unknown): boolean => isRecord(v) && reportsBehind(String((isRecord(v.provenance) ? v.provenance.source : v.source) ?? '')).includes(source.filingId);
  const figures = new Set<unknown>();
  const collectFigures = (v: unknown): void => { if (isRecord(v) && isFigure(v) && 'id' in v) figures.add(v.id); if (Array.isArray(v)) v.forEach(collectFigures); else if (isRecord(v)) Object.values(v).forEach(collectFigures); };
  collectFigures(value);
  // The line with both figures of "said and reported" is copied from the documents, so it goes when either of them does.
  const cited = new Set<unknown>();
  const collectCited = (v: unknown): void => { if (Array.isArray(v)) v.forEach(collectCited); else if (isRecord(v)) { if (v.type === 'passage' && v.filingId === source.filingId) cited.add(v.id); Object.values(v).forEach(collectCited); } };
  collectCited(value);
  const isBoth = (v: Record<string, unknown>) => typeof v.text === 'string' && v.text.startsWith(BOTH_FIGURES) && Array.isArray(v.citationIds) && v.citationIds.some((id) => cited.has(id));
  const restsOn = (ids: unknown) => Array.isArray(ids) && ids.some((id) => figures.has(id));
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
    if (typeof v.text === 'string' && (isBoth(v) || restsOn(v.citationIds) || (Array.isArray(v.citations) && v.citations.some(isFigure)))) v = { ...v, text: SOURCE_DELETED };
    if (typeof v.headline === 'string' && restsOn(v.headlineCitationIds)) v = { ...v, headline: SOURCE_DELETED };
    if (v.filingId === source.filingId) {
      // A citation keeps its shape so the answer still opens. An audit entry keeps only its place in the list.
      if (v.type === 'passage') {
        const kept = { ...v };
        // The words around the quote, and the other marked parts, are the document's too. So is the link it came from.
        delete kept.context;
        delete kept.marks;
        return { ...kept, filingId: 'deleted', filingTitle: 'Deleted document', page: null, section: null, quote: SOURCE_DELETED, ...(isRecord(v.provenance) ? { provenance: { ...v.provenance, sourceUrl: null } } : {}) };
      }
      return { ...('id' in v ? { id: v.id } : {}), deleted: true };
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  };
  return walk(value) as T;
}
