import { quotationsIn } from '../ai/validation/answer.ts';

export const SOURCE_DELETED = 'Source deleted';
export interface DeletedSource { filingId: string; title: string; text: string }

/** Lower case, plain quotes, single spaces: how a quote is compared with the document. */
const flat = (s: string) => s.normalize('NFKC').replace(/[“”„″«»]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
const QUOTED = /(["“„”])([^"“„”]{2,1500})(["”“])/g;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Takes everything that came word for word from a deleted document out of saved JSON: its citations, its title,
 * and quotations in the prose. Conclusions in the model's own words stay. Quotes from other sources are not touched.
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
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return cleanText(v);
    if (Array.isArray(v)) return v.map(walk);
    if (!isRecord(v)) return v;
    if (v.filingId === source.filingId) {
      // A citation keeps its shape so the answer still opens. An audit entry keeps only its place in the list.
      if (v.type === 'passage') return { ...v, filingId: 'deleted', filingTitle: 'Deleted document', page: null, section: null, quote: SOURCE_DELETED };
      return { ...('id' in v ? { id: v.id } : {}), deleted: true };
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  };
  return walk(value) as T;
}
