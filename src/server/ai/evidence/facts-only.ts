import { yearCompared } from '../../finance/change.ts';
import { changesTold, lackingNotes, type Many } from '../agents/many.ts';
import type { Answer, InstrumentRef } from '../../../contracts/index.ts';
import { BOARD_LIMITS } from '../../../contracts/board.ts';
import { endSentence } from '../../../lib/text.ts';
import { list } from '../../../lib/board/rules.ts';
import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { addMetrics, newestFirst } from '../tools/market-tools.ts';
import type { AiDeps } from '../types.ts';
import { normaliseText } from '../validation/grounding.ts';
import { yearsIn } from '../validation/comparison.ts';
import { displayValue, longDate } from './format.ts';
import { EvidenceLedger } from './ledger.ts';
import { asksWhatLenderOwes, lenderDebt } from './lender-debt.ts';
import { choosePassages } from './passages.ts';
import { GRAMMAR, isRiskQuestion, overviewMetrics, RISK_QUERY, searchTerms, topicMetrics } from './topics.ts';
import { safeLabel } from './untrusted.ts';

/** More than are shown, because most passages mention a word without saying anything about it. */
const SEARCHED = 16;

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
/** Finds the companies named in the question, in the order they are written. Only strong matches count: showing the wrong company's figures is worse than showing none. */
export async function companiesInQuestion(question: string, market: AiDeps['market']): Promise<InstrumentRef[]> {
  // A name does not run across a comma, so a list of companies stays a list.
  const parts = normaliseText(question).replace(/['’]s\b/g, '').split(/[,;:?!()"“”]+/).map((part) => part.split(/[^\p{L}\p{N}&.-]+/u).map((w) => w.replace(/^[.-]+|[.-]+$/g, '')).filter(Boolean));
  const phrases = new Map<string, number>();
  const starts = parts.map((_, k) => parts.slice(0, k).reduce((n, t) => n + t.length, 0));
  for (let size = 3; size >= 1; size -= 1) for (const [k, tokens] of parts.entries()) for (let i = 0; i + size <= tokens.length; i += 1) {
    const slice = tokens.slice(i, i + size);
    if (slice.some((w) => GRAMMAR.has(w.toLowerCase())) || slice.every((w) => COMMON.has(w.toLowerCase())) || slice.join('').length < 2 || (size === 1 && /^\d+$/.test(slice[0]))) continue;
    const phrase = slice.join(' ');
    if (!phrases.has(phrase)) phrases.set(phrase, starts[k] + i);
  }
  const found: { company: InstrumentRef; at: number }[] = [];
  const covered = new Set<string>();
  // Asked together: one after the other would make the person wait for every trip to the database.
  const all = [...phrases.keys()], capital = (p: string) => p.split(' ').every((w) => /^[\p{Lu}\p{N}&]/u.test(w));
  // Of a long message only so much can be looked up. Names are usually written with a capital, and the question comes last.
  const wanted = all.length <= MOST_LOOKED_UP ? all : [...all.filter(capital), ...all.filter((p) => !capital(p)).sort((a, b) => phrases.get(b)! - phrases.get(a)!)].slice(0, MOST_LOOKED_UP).sort((a, b) => b.split(' ').length - a.split(' ').length);
  const hits = await Promise.all(wanted.map((phrase) => market.searchInstruments(phrase, { limit: 6 })));
  for (const [n, phrase] of wanted.entries()) {
    const low = phrase.toLowerCase();
    if ([...covered].some((c) => c.includes(low))) continue;
    const hit = pickCompany(phrase, hits[n]);
    if (hit && !found.some((f) => f.company.id === hit.id)) { found.push({ company: hit, at: phrases.get(phrase)! }); covered.add(low); }
    if (found.length === MOST_FOUND) break;
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.company);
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

/** Years in the question for which nothing is shown. Said in words, or last year's figures look like an answer. */
function yearsWithout(question: string, name: string, shown: readonly { periodEnd: string | null }[]): string[] {
  const held = shown.flatMap((f) => (f.periodEnd ? [f.periodEnd] : [])).sort();
  if (!held.length) return [];
  const newest = held.at(-1)!;
  return [...new Set(yearsIn(question))].filter((y) => !held.some((d) => d.startsWith(String(y)))).map((y) => (y > Number(newest.slice(0, 4)) ? `We have no accounts of ${name} for ${y} yet. The newest are for the year to ${longDate(newest)}.` : `The figures here are not for ${y}. They are for the ${held[0] === newest ? '' : 'years up to the '}year to ${longDate(newest)}.`));
}

/** The latest year against the one before, by value alone. Whether a move is good or bad is not ours to say. */
type Move = 'up' | 'down' | 'same' | 'single';
const MOVE_TITLE: Record<Move, string> = { up: 'Went up in the latest year', down: 'Went down in the latest year', same: 'Did not change in the latest year', single: 'Only one year to show' };
type Known = ReturnType<EvidenceLedger['addFact']>;
const moveOf = ([latest, before]: Known[]): Move => (!before ? 'single' : latest.value! > before.value! ? 'up' : latest.value! < before.value! ? 'down' : 'same');
const factBlock = (f: Known) => ({ text: `${f.label}: ${displayValue(f.value, f.unit, f.currency)}`, citationIds: [f.id] });

export async function buildFactsOnly(input: { question: string; userId: string; instruments: InstrumentRef[]; reason: string; allowEmbedding: boolean; /** The companies of the conversation, for a question that names none. */ aside?: readonly InstrumentRef[]; /** Figures of a comparison of many, fetched already. */ many?: Many; /** The question asked whether to buy, sell or hold. */ advice?: boolean }, deps: AiDeps): Promise<{ answer: Answer; ledger: EvidenceLedger }> {
  const ledger = new EvidenceLedger();
  const named = input.many ? input.many.companies : input.instruments.length ? input.instruments : await companiesInQuestion(input.question, deps.market);
  const instruments = (named.length ? named : [...(input.aside ?? [])]).slice(0, BOARD_LIMITS.companies);
  ledger.setUserCompanies(instruments);
  const gaps = [input.reason];
  const question = normaliseText(input.question);
  const nameOf = (i: InstrumentRef) => safeLabel(i.name, 60);

  // Without a company the search would range over everyone's filings and return noise. Without a subject there is nothing to look for.
  const terms = searchTerms(question, instruments.flatMap((i) => [i.name, i.symbol]));
  const query = isRiskQuestion(question) && terms.every((t) => /^risk/.test(t.word)) ? RISK_QUERY : terms.map((t) => t.word.replaceAll('|', ' ')).join(' ');
  const found = instruments.length && query ? await deps.filings.search({ query, instrumentIds: instruments.map((i) => i.id), viewerId: input.userId, limit: SEARCHED, allowEmbedding: input.allowEmbedding }) : [];
  const quotes = choosePassages(found, ledger, terms, question);

  const sections: Answer['sections'] = [];
  let overview = false;
  // Many companies are read measure by measure, in order. Company by company nobody could compare them.
  const many = instruments.length >= 5;
  if (many) {
    const keys = input.many?.keys ?? [...new Set(instruments.flatMap((i) => { const { asked } = topicMetrics(question, i.entityType); return asked.length ? asked : overviewMetrics(i.entityType).filter((k) => METRIC_BY_KEY.get(k)?.unit !== 'currency'); }))].slice(0, 5);
    const facts: Known[] = [];
    if (input.many) for (const c of input.many.companies) for (const p of newestFirst(input.many.points.get(c.id) ?? [])) ledger.addMetric(c, p);
    if (input.many?.change) {
      const { change } = input.many;
      for (const k of change.keys) { const told = changesTold(k, input.many, [...ledger.facts.values()]); if (told.length) sections.push({ title: `How far each moved ${change.newest ? `since ${change.from}` : `from ${change.from} to ${change.to}`}`, blocks: told }); }
    }
    if (input.many) for (const k of keys) { const mine = [...ledger.facts.values()].filter((f) => f.metricKeys?.[0] === k && f.value !== null), year = yearCompared(input.many.year, mine.map((f) => Number(f.periodEnd!.slice(0, 4)))); facts.push(...mine.filter((f) => f.periodEnd!.startsWith(String(year)))); }
    else for (const i of instruments) facts.push(...(await addMetrics({ deps, ledger }, i, keys, 'ANNUAL', 1)).facts.filter((f) => f.value !== null));
    for (const k of keys) {
      const d = METRIC_BY_KEY.get(k)!, low = d.higherIsBetter === false, mine = facts.filter((f) => f.metricKeys?.[0] === k).sort((a, b) => (low ? a.value! - b.value! : b.value! - a.value!));
      if (mine.length) sections.push({ title: `${d.label}${input.many ? ` in ${mine[0].periodEnd!.slice(0, 4)}` : ''}, ${low ? 'lowest' : 'highest'} first`, blocks: mine.map((f) => ({ text: `${f.company!.name}: ${displayValue(f.value, f.unit, f.currency)}`, citationIds: [f.id] })) });
      const absent = instruments.filter((i) => !mine.some((f) => f.company!.id === i.id));
      if (absent.length && !input.many) gaps.push(`${d.label} is not available for ${list(absent.map(nameOf))}.`);
    }
  }
  if (input.many) gaps.push(...lackingNotes({ input: { question, many: input.many }, ledger }));
  // What a lender owes stands in its accounts and in no measure, so it is looked up for each, however many they are.
  for (const i of many ? instruments : []) if (asksWhatLenderOwes(question, i.entityType)) { const found = await lenderDebt(i, 1, { deps, ledger }); sections.push(...found.sections); gaps.push(...found.gaps); }
  for (const instrument of many ? [] : instruments) {
    const topic = topicMetrics(question, instrument.entityType);
    const owes = asksWhatLenderOwes(question, instrument.entityType);
    if (owes) {
      const found = await lenderDebt(instrument, instruments.length > 1 ? 1 : 2, { deps, ledger });
      sections.push(...found.sections);
      gaps.push(...found.gaps);
    }
    // A question about something we have no figure for is answered from the filings alone when they speak about it.
    const general = topic.keys.length === 0 && !owes && (input.advice === true || quotes.length === 0);
    overview ||= general;
    const keys = general ? overviewMetrics(instrument.entityType) : topic.keys;
    if (!keys.length) continue;
    const { facts } = await addMetrics({ deps, ledger }, instrument, keys, 'ANNUAL', instruments.length > 1 ? 1 : 2);
    gaps.push(...yearsWithout(question, nameOf(instrument), facts));
    const byKey = keys.map((k) => facts.filter((f) => f.value !== null && f.metricKeys?.[0] === k)).filter((f) => f.length > 0);
    if ((general || input.advice) && instruments.length === 1) {
      for (const move of ['up', 'down', 'same', 'single'] as const) {
        const mine = byKey.filter((f) => moveOf(f) === move);
        if (mine.length) sections.push({ title: `${MOVE_TITLE[move]}: ${nameOf(instrument)}`, blocks: mine.flat().map(factBlock) });
      }
    } else if (byKey.length) sections.push({ title: `Figures: ${nameOf(instrument)}`, blocks: byKey.flat().map(factBlock) });
    const absent = (general ? keys : topic.asked).filter((k) => !facts.some((f) => f.value !== null && f.metricKeys?.[0] === k));
    if (absent.length) gaps.push(`Not available for ${nameOf(instrument)}: ${absent.map((k) => METRIC_BY_KEY.get(k)?.label).join(', ')}.`);
  }

  const blocks = quotes.map(({ passage, id, quote }) => { ledger.showQuote(id, quote); return { text: `${safeLabel(passage.filing.title, 80)}: "${quote}"`, citationIds: [id] }; });
  if (blocks.length) sections.push({ title: 'From the filings', blocks });
  gaps.push(...ledger.cautionsFor(sections.flatMap((s) => s.blocks).flatMap((b) => b.citationIds)));
  const names = list(instruments.map(nameOf));
  if (!instruments.length) gaps.push('We could not tell which company you mean. Pick one from the search box and ask again.');
  else if (overview && !input.advice && sections.length && !(terms.length && terms.every((t) => t.movement))) gaps.push('We could not match your question to a figure or a passage, so these are the main figures. Naming a measure helps, for example debt, margins or cash.');
  else if (!blocks.length && sections.length && terms.some((t) => !t.movement)) gaps.push('No passage in the filings we have read answers this directly.');
  const first = sections.flatMap((s) => s.blocks).find((b) => b.citationIds.length > 0);
  return {
    ledger,
    answer: {
      headline: sections.length ? endSentence(`Here is what we have for your question about ${names}`) : names ? `We don’t have reported numbers or filings for ${names} yet.` : 'We don’t have an answer for this yet.',
      headlineCitationIds: first?.citationIds ?? [], sections, gaps, followUps: [],
    },
  };
}
