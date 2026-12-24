import type { Answer, InstrumentRef } from '../../../contracts/index.ts';
import { endSentence } from '../../../lib/text.ts';
import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { addMetrics } from '../tools/market-tools.ts';
import type { AiDeps } from '../types.ts';
import { normaliseText } from '../validation/grounding.ts';
import { displayValue } from './format.ts';
import { EvidenceLedger } from './ledger.ts';
import { asksWhatLenderOwes, lenderDebt } from './lender-debt.ts';
import { choosePassages } from './passages.ts';
import { GRAMMAR, isRiskQuestion, overviewMetrics, RISK_QUERY, searchTerms, topicMetrics } from './topics.ts';
import { safeLabel } from './untrusted.ts';

/** More than are shown, because most passages mention a word without saying anything about it. */
const SEARCHED = 16;

/** Fine inside a name ("Example Bank"), but not a name alone. */
const COMMON = new Set('ago bank banks cash change changed changes company companies debt filing filings flags good growth india indian limited ltd main make many margin margins news profit profits quarter quarters ratio red report reports results revenue risk risks sales share shares stock stocks annual value'.split(' '));
const bareName = (name: string) => name.toLowerCase().replace(/[.,]/g, '').replace(/\s+(?:ltd|limited|inc|corp|corporation|plc|co|company)$/g, '').trim();
/** One company, or nothing when the words could mean several. The same company on two exchanges counts as one. */
function pickCompany(phrase: string, hits: readonly InstrumentRef[]): InstrumentRef | null {
  const low = phrase.toLowerCase();
  const only = (list: InstrumentRef[]) => (new Set(list.map((h) => bareName(h.name))).size === 1 ? list[0] : null);
  // US tickers include everyday words (NOW, COST, WELL), so lower case only counts for Indian symbols.
  const bySymbol = hits.filter((h) => h.symbol.toLowerCase() === low && (phrase === phrase.toUpperCase() || h.country === 'IN'));
  if (bySymbol.length) return only(bySymbol);
  const byName = hits.filter((h) => bareName(h.name) === bareName(phrase));
  if (byName.length) return only(byName);
  return only(hits.filter((h) => h.name.toLowerCase().startsWith(`${low} `)));
}

/** Finds a company named in the question. Only strong matches count: showing the wrong company's figures is worse than showing none. */
export async function companiesInQuestion(question: string, market: AiDeps['market']): Promise<InstrumentRef[]> {
  const tokens = normaliseText(question).replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}&.-]+/u).map((w) => w.replace(/^[.-]+|[.-]+$/g, '')).filter(Boolean);
  const phrases: string[] = [];
  for (let size = 3; size >= 1; size -= 1) for (let i = 0; i + size <= tokens.length; i += 1) {
    const slice = tokens.slice(i, i + size);
    if (slice.some((w) => GRAMMAR.has(w.toLowerCase())) || slice.every((w) => COMMON.has(w.toLowerCase())) || slice.join('').length < 2 || (size === 1 && /^\d+$/.test(slice[0]))) continue;
    phrases.push(slice.join(' '));
  }
  const found: InstrumentRef[] = [];
  const covered = new Set<string>();
  // Asked together: one after the other would make the person wait for every trip to the database.
  const wanted = phrases.slice(0, 12);
  const hits = await Promise.all(wanted.map((phrase) => market.searchInstruments(phrase, { limit: 6 })));
  for (const [n, phrase] of wanted.entries()) {
    const low = phrase.toLowerCase();
    if ([...covered].some((c) => c.includes(low))) continue;
    const hit = pickCompany(phrase, hits[n]);
    if (hit && !found.some((f) => f.id === hit.id)) { found.push(hit); covered.add(low); }
    if (found.length === 3) break;
  }
  return found;
}

/** The latest year against the one before, by value alone. Whether a move is good or bad is not ours to say. */
type Move = 'up' | 'down' | 'same' | 'single';
const MOVE_TITLE: Record<Move, string> = { up: 'Went up in the latest year', down: 'Went down in the latest year', same: 'Did not change in the latest year', single: 'Only one year to show' };
type Known = ReturnType<EvidenceLedger['addFact']>;
const moveOf = ([latest, before]: Known[]): Move => (!before ? 'single' : latest.value! > before.value! ? 'up' : latest.value! < before.value! ? 'down' : 'same');
const factBlock = (f: Known) => ({ text: `${f.label}: ${displayValue(f.value, f.unit, f.currency)}`, citationIds: [f.id] });

export async function buildFactsOnly(input: { question: string; userId: string; instruments: InstrumentRef[]; reason: string; allowEmbedding: boolean; /** The question asked whether to buy, sell or hold. */ advice?: boolean }, deps: AiDeps): Promise<{ answer: Answer; ledger: EvidenceLedger }> {
  const ledger = new EvidenceLedger();
  const instruments = input.instruments.length ? input.instruments : await companiesInQuestion(input.question, deps.market);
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
  for (const instrument of instruments) {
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
  const names = instruments.map(nameOf).join(' and ');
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
