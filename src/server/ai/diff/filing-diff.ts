import type { Passage } from '../../../contracts/services.ts';

/**
 * What changed between two filings, computed by code. Sections are matched by heading, then
 * sentences are compared inside each matched pair. AI may explain the result but never produces it.
 */
export interface DiffSentence { text: string; chunkId: string; page: number | null }
export interface SectionDiff {
  section: string; status: 'MATCHED' | 'ADDED' | 'REMOVED';
  added: DiffSentence[]; removed: DiffSentence[]; changed: { before: DiffSentence; after: DiffSentence; similarity: number }[]; unchanged: number;
}
export interface FilingDiff { sections: SectionDiff[]; totals: { added: number; removed: number; changed: number; unchanged: number }; truncated: boolean }

const CHANGED_AT = 0.6;
const HEADING_AT = 0.6;
/** Pairwise comparison is quadratic; above this many leftovers in one section we report adds and removes only. */
const MAX_PAIRWISE = 400;

const normalise = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}%.]+/gu, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s: string) => normalise(s).split(' ').filter(Boolean);
/** "Item 1A. Risk Factors" and "ITEM 1A - RISK FACTORS" are the same heading. */
const heading = (s: string | null) => normalise(s ?? '').replace(/^(?:(?:item|section|note|part)\s+)?[\divx]+[a-z]?\.?\s+(?=\p{L})/u, '') || 'other';

function dice(a: readonly string[], b: readonly string[]): number {
  if (!a.length || !b.length) return 0;
  const counts = new Map<string, number>();
  for (const t of a) counts.set(t, (counts.get(t) ?? 0) + 1);
  let shared = 0;
  for (const t of b) { const c = counts.get(t) ?? 0; if (c > 0) { shared += 1; counts.set(t, c - 1); } }
  return (2 * shared) / (a.length + b.length);
}

const ABBREVIATION = /(?:\b(?:mr|mrs|ms|dr|rs|no|nos|inc|ltd|co|corp|vs|approx|fig|st|u\.s|i\.e|e\.g|etc)|\b\p{L})\.$/iu;
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let current = '';
  for (const piece of text.replace(/\s*\n\s*\n\s*/g, '\u0001').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+|\u0001/)) {
    current = current ? `${current} ${piece}` : piece;
    if (ABBREVIATION.test(current)) continue;
    out.push(current.trim());
    current = '';
  }
  if (current.trim()) out.push(current.trim());
  return out.filter((s) => tokens(s).length >= 4);
}

interface Section { title: string; key: string; sentences: (DiffSentence & { norm: string; toks: string[] })[] }
function sectionsOf(chunks: readonly Passage[]): Section[] {
  const map = new Map<string, Section>();
  for (const c of chunks) {
    const key = heading(c.section);
    const section = map.get(key) ?? { title: c.section ?? 'Other', key, sentences: [] };
    const seen = new Set(section.sentences.slice(-6).map((s) => s.norm)); // overlapping chunks repeat their edges
    for (const text of splitSentences(c.text)) {
      const norm = normalise(text);
      if (!seen.has(norm)) section.sentences.push({ text, chunkId: c.chunkId, page: c.page, norm, toks: tokens(text) });
    }
    map.set(key, section);
  }
  return [...map.values()];
}

const plain = ({ text, chunkId, page }: DiffSentence): DiffSentence => ({ text, chunkId, page });

function compare(title: string, before: Section, after: Section): { diff: SectionDiff; truncated: boolean } {
  const pool = new Map<string, number>();
  for (const s of before.sentences) pool.set(s.norm, (pool.get(s.norm) ?? 0) + 1);
  const fresh = after.sentences.filter((s) => { const c = pool.get(s.norm) ?? 0; if (c > 0) { pool.set(s.norm, c - 1); return false; } return true; });
  const unchanged = after.sentences.length - fresh.length;
  const gone = before.sentences.filter((s) => { const c = pool.get(s.norm) ?? 0; if (c > 0) { pool.set(s.norm, c - 1); return true; } return false; });

  const truncated = fresh.length > MAX_PAIRWISE || gone.length > MAX_PAIRWISE;
  const changed: SectionDiff['changed'] = [];
  const usedBefore = new Set<number>();
  const usedAfter = new Set<number>();
  if (!truncated) {
    const pairs = fresh.flatMap((a, i) => gone.map((b, j) => ({ i, j, score: dice(a.toks, b.toks) })).filter((p) => p.score >= CHANGED_AT)).sort((x, y) => y.score - x.score);
    for (const { i, j, score } of pairs) {
      if (usedAfter.has(i) || usedBefore.has(j)) continue;
      usedAfter.add(i); usedBefore.add(j);
      changed.push({ before: plain(gone[j]), after: plain(fresh[i]), similarity: Math.round(score * 100) / 100 });
    }
  }
  return { truncated, diff: { section: title, status: 'MATCHED', unchanged, changed, added: fresh.filter((_, i) => !usedAfter.has(i)).map(plain), removed: gone.filter((_, j) => !usedBefore.has(j)).map(plain) } };
}

export function diffFilings(older: readonly Passage[], newer: readonly Passage[]): FilingDiff {
  const before = sectionsOf(older);
  const after = sectionsOf(newer);
  const taken = new Set<string>();
  let truncated = false;
  const sections: SectionDiff[] = after.map((section) => {
    const free = before.filter((b) => !taken.has(b.key));
    const match = free.find((b) => b.key === section.key)
      ?? free.map((b) => ({ b, score: dice(b.key.split(' '), section.key.split(' ')) })).filter((m) => m.score >= HEADING_AT && !after.some((a) => a.key === m.b.key)).sort((x, y) => y.score - x.score)[0]?.b;
    if (!match) return { section: section.title, status: 'ADDED', added: section.sentences.map(plain), removed: [], changed: [], unchanged: 0 };
    taken.add(match.key);
    const result = compare(section.title, match, section);
    truncated ||= result.truncated;
    return result.diff;
  });
  for (const b of before) if (!taken.has(b.key)) sections.push({ section: b.title, status: 'REMOVED', added: [], removed: b.sentences.map(plain), changed: [], unchanged: 0 });
  const sum = (pick: (s: SectionDiff) => number) => sections.reduce((t, s) => t + pick(s), 0);
  return { sections, truncated, totals: { added: sum((s) => s.added.length), removed: sum((s) => s.removed.length), changed: sum((s) => s.changed.length), unchanged: sum((s) => s.unchanged) } };
}
