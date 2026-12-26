import { BOARD_LIMITS } from '../../../contracts/board.ts';
import type { InstrumentRef } from '../../../contracts/index.ts';
import type { AiDeps } from '../types.ts';
import { normaliseText } from '../validation/grounding.ts';
import { GRAMMAR } from './topics.ts';
import { anotherName, isFamily, namesInLatin } from './unlisted.ts';

/** Fine inside a name ("Example Bank"), but not a name alone. */
const COMMON = new Set('ago dr bank banks cash change changed changes company companies debt filing filings flags good growth india indian limited ltd main make many margin margins news profit profits quarter quarters ratio red report reports results revenue risk risks sales share shares stock stocks annual value'.split(' '));
/** Letters that decide, whatever the typing: "Dr. Reddy's Laboratories Limited" is "dr reddy laboratories" and also "dr reddys laboratories". */
const LEGAL = /\s+(?:ltd|limited|inc|corp|corporation|plc|co|company)$/;
const plainName = (name: string) => name.toLowerCase().replace(/[.,]/g, '').replace(/[’'`]/g, "'").trim().replace(LEGAL, '').trim();
const spellings = (name: string): string[] => { const p = plainName(name); return [...new Set([p.replace(/'s\b/g, '').replace(/'/g, ''), p.replace(/'/g, '')])]; };
const bareName = (name: string) => spellings(name)[0];
/** One company, or nothing when the words could mean several. The same company on two exchanges counts as one. */
function pickCompany(phrase: string, hits: readonly InstrumentRef[]): InstrumentRef | null {
  const low = phrase.toLowerCase();
  const only = (list: InstrumentRef[]) => (new Set(list.map((h) => bareName(h.name))).size === 1 ? list[0] : null);
  // US tickers include everyday words (NOW, COST, WELL), so lower case only counts for Indian symbols.
  const bySymbol = hits.filter((h) => h.symbol.toLowerCase() === low && (phrase === phrase.toUpperCase() || h.country === 'IN'));
  if (bySymbol.length) return only(bySymbol);
  const typed = new Set(spellings(phrase));
  const byName = hits.filter((h) => spellings(h.name).some((n) => typed.has(n)));
  if (byName.length) return only(byName);
  return only(hits.filter((h) => spellings(h.name).some((n) => [...typed].some((t) => n.startsWith(`${t} `)))));
}

/** More than a board holds, so that we can say who was left out. */
const MOST_FOUND = BOARD_LIMITS.companies + 3;
const MOST_LOOKED_UP = 40;
export interface Named { companies: InstrumentRef[]; /** Names of companies that are not in our list, as they were typed: "Tata Motors". */ unlisted: string[] }
/** Finds the companies named in the question, in the order they are written. Only strong matches count: showing the wrong company's figures is worse than showing none. */
export const companiesInQuestion = async (question: string, market: AiDeps['market']): Promise<InstrumentRef[]> => (await namesInQuestion(question, market)).companies;
/** The same, with the names that belong to no company of ours though they begin like one. */
export async function namesInQuestion(question: string, market: AiDeps['market']): Promise<Named> {
  // A name does not run across a comma, so a list of companies stays a list.
  const parts = namesInLatin(normaliseText(question)).replace(/['’]s\b/g, '').split(/[,;:?!()"“”]+/).map((part) => part.split(/[^\p{L}\p{N}&.-]+/u).map((w) => w.replace(/^[.-]+|[.-]+$/g, '')).filter(Boolean));
  const capitals = parts.flat().some((w) => /^\p{Ll}/u.test(w)), phrases = new Map<string, { at: number; spots: { tokens: string[]; i: number; size: number }[] }>();
  const starts = parts.map((_, k) => parts.slice(0, k).reduce((n, t) => n + t.length, 0));
  for (let size = 3; size >= 1; size -= 1) for (const [k, tokens] of parts.entries()) for (let i = 0; i + size <= tokens.length; i += 1) {
    const slice = tokens.slice(i, i + size);
    if (slice.some((w) => GRAMMAR.has(w.toLowerCase())) || slice.every((w) => COMMON.has(w.toLowerCase())) || slice.join('').length < 2 || (size === 1 && /^\d+$/.test(slice[0]))) continue;
    const phrase = slice.join(' '), known = phrases.get(phrase);
    if (known) known.spots.push({ tokens, i, size }); else phrases.set(phrase, { at: starts[k] + i, spots: [{ tokens, i, size }] });
  }
  const found: { company: InstrumentRef; at: number }[] = [], unlisted = new Set<string>();
  const covered = new Set<string>();
  // Asked together: one after the other would make the person wait for every trip to the database.
  const all = [...phrases.keys()], capital = (p: string) => p.split(' ').every((w) => /^[\p{Lu}\p{N}&]/u.test(w));
  // Of a long message only so much can be looked up. Names are usually written with a capital, and the question comes last.
  const wanted = all.length <= MOST_LOOKED_UP ? all : [...all.filter(capital), ...all.filter((p) => !capital(p)).sort((a, b) => phrases.get(b)!.at - phrases.get(a)!.at)].slice(0, MOST_LOOKED_UP).sort((a, b) => b.split(' ').length - a.split(' ').length);
  const hits = await Promise.all(wanted.map((phrase) => market.searchInstruments(phrase, { limit: 6 })));
  for (const [n, phrase] of wanted.entries()) {
    const low = phrase.toLowerCase(), seen = [...covered].some((c) => c.includes(low));
    const hit = pickCompany(phrase, hits[n]);
    if (!hit ? !isFamily(phrase) : seen && !isFamily(phrase)) continue;
    const whole = hit !== null && (hit.symbol.toLowerCase() === low || spellings(hit.name).some((s) => spellings(phrase).includes(s)));
    let mine = false;
    // The same word can name our company in one place and a sister of it in another: "HDFC Life and HDFC".
    for (const { tokens, i, size } of phrases.get(phrase)!.spots) {
      const other = anotherName(tokens, i, size, hit && { whole }, capitals);
      // "Sun Pharma" is Sun Pharmaceutical: the words that follow are the beginnings of words of its own name.
      const own = hit?.name.toLowerCase().split(/[^\p{L}\p{N}&]+/u) ?? [];
      if (!other || (hit && !other.before && tokens.slice(i + size, i + size + other.after).every((w) => own.some((o) => o.startsWith(w.toLowerCase()))))) { mine = true; continue; }
      const name = tokens.slice(i - other.before, i + size + other.after).join(' ');
      if ([...covered].some((c) => c.includes(name.toLowerCase()))) continue;
      unlisted.add(name); covered.add(name.toLowerCase());
    }
    if (hit && mine && !seen && !found.some((f) => f.company.id === hit.id)) { found.push({ company: hit, at: phrases.get(phrase)!.at }); covered.add(low); }
    if (found.length === MOST_FOUND) break;
  }
  return { companies: found.sort((a, b) => a.at - b.at).map((f) => f.company), unlisted: [...unlisted] };
}

/** First words of many names that are ordinary words too. Nobody means a company by them alone. */
const EVERYDAY = new Set('state bank indian india power oil steel coal sun titan general national united new city global great standard'.split(' '));
/** "Tata", when it opens the names of several companies. Null for a request for a list, such as "which companies have a high ROCE". */
export async function companiesSharingAName(question: string, market: AiDeps['market']): Promise<{ word: string; companies: InstrumentRef[] } | null> {
  if (/\b(?:companies|stocks|which|find|screen|list)\b|\bk(?:au|o)n\s?s[aei]/i.test(question)) return null;
  const words = [...new Set(normaliseText(question).match(/\p{L}{4,}/gu) ?? [])].filter((w) => ![GRAMMAR, COMMON, EVERYDAY].some((s) => s.has(w.toLowerCase()))).slice(0, 12);
  const hits = await Promise.all(words.map((w) => market.searchInstruments(w, { limit: 6 })));
  for (const [i, word] of words.entries()) {
    const same = hits[i].filter((h) => bareName(h.name).split(' ')[0] === word.toLowerCase());
    if (new Set(same.map((h) => bareName(h.name))).size > 1) return { word, companies: same };
  }
  return null;
}
