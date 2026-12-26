import { shortName } from '../../../features/company/name.ts';
import { list } from '../../../lib/board/rules.ts';
import type { InstrumentRef } from '../../../contracts/index.ts';
import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { pointsBetween } from '../../finance/change.ts';
import { askedChange, wantsFall } from '../evidence/change.ts';
import type { EvidenceLedger } from '../evidence/ledger.ts';
import { displayValue } from '../evidence/format.ts';
import { labelOf, type Told } from '../validation/changes.ts';
import { yearsIn } from '../validation/comparison.ts';
import type { Fact } from '../validation/factsheet.ts';
import { countable, placeInWords } from '../validation/ranking.ts';

/** What our own code says in an answer because a model says it unclearly, or not at all. Every figure comes from the ledger. */
const yearOf = (f: Fact) => Number(f.periodEnd!.slice(0, 4));
const start = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
const owns = (name: string) => `${name}${/s$/.test(name) ? '’' : '’s'}`;

const EVERY_YEAR = /\b(?:steadily|every\s+(?:single\s+)?year|each\s+year|year\s+after\s+year|continuous(?:ly)?|constantly|consistently|relentlessly|har\s+saal)\b/i;
/** "Is now the worst among", said of the company and not asked with "which". */
const AT_THE_END = /\b(?:is|are|was|were|being)\s+(?:now\s+|also\s+|still\s+|already\s+)?(?:the\s+)?(worst|best|highest|lowest)\b/i;
const COLLAPSED = /\b(?:collaps\w*|soar(?:s|ed|ing)?|explod\w*|surg(?:e[ds]?|ing)|plung\w*|crash\w*|sky-?rocket\w*|blow(?:n|ing)?\s+up|blew\s+up|out\s+of\s+control)\b/i;
/** A move that nobody would call a collapse. */
const SMALL_SHARE = 0.25;

/**
 * A question can rest on something that is not so: "rising every year, now the worst, why did it collapse?" Left alone, an
 * answer beside it reads like a yes. Null when nothing is claimed or the figures bear it out.
 */
export function notWhatFiguresShow(question: string, company: InstrumentRef, keys: readonly string[], ledger: EvidenceLedger): Told | null {
  const facts = [...ledger.facts.values()], [key] = keys, name = shortName(company), from = Math.min(...yearsIn(question));
  if (!key || METRIC_BY_KEY.get(key)?.unit !== 'percent') return null;
  const own = facts.filter((f) => f.company?.id === company.id && f.metricKeys?.length === 1 && f.metricKeys[0] === key && !f.derived && f.periodType !== 'QUARTER' && f.value !== null && f.periodEnd && (!Number.isFinite(from) || yearOf(f) >= from)).sort((a, b) => a.periodEnd!.localeCompare(b.periodEnd!)).slice(-6);
  if (own.length < 3) return null;
  const moves = own.slice(1).map((f, i) => ({ year: yearOf(f), points: pointsBetween(own[i].value!, f.value!).points })), way = askedChange(question)?.way;
  const down = way && way !== 'any' ? wantsFall(way, key) : null, lowGood = METRIC_BY_KEY.get(key)?.higherIsBetter === false;
  const steady = EVERY_YEAR.test(question) && down !== null && !moves.every((m) => (down ? m.points < 0 : m.points > 0));
  const change = pointsBetween(own[0].value!, own.at(-1)!.value!).points, worse = lowGood ? change : -change;
  const collapsed = COLLAPSED.test(question) && worse < Math.abs(own[0].value!) * SMALL_SHARE;
  const newest = own.at(-1)!, group = facts.filter((f) => countable(f) && f.metricKeys![0] === key && yearOf(f) === yearOf(newest)), said = AT_THE_END.exec(question)?.[1].toLowerCase();
  const wantsHigh = said === 'highest' || (said === 'worst' && lowGood) || (said === 'best' && !lowGood), end = said && group.length >= 3 ? (wantsHigh ? Math.max : Math.min)(...group.map((f) => f.value!)) : null;
  const misplaced = end !== null && displayValue(end, 'percent') !== displayValue(newest.value, 'percent');
  if (!steady && !collapsed && !misplaced) return null;
  const years = (up: boolean) => list(moves.filter((m) => (up ? m.points > 0 : m.points < 0)).map((m) => String(m.year))), moved = [years(true) && `rose in ${years(true)}`, years(false) && `fell in ${years(false)}`].filter(Boolean).join(' and ');
  const place = said ? placeInWords(newest, facts, name, labelOf(key)) : null;
  return {
    text: `The figures do not show that. ${owns(name)} ${labelOf(key)} was ${list(own.map((f) => `${displayValue(f.value, f.unit)} in ${yearOf(f)}`))}.${moved ? ` It ${moved}.` : ''}${place ? ` ${place}` : ''}`,
    citationIds: own.map((f) => f.id),
  };
}

const SILENT = 'the report does not say how';
const BASIS = /\b(?:on\s+what\s+basis|what\s+basis|which\s+basis|how\s+(?:is|are|do|does)\b[^.?!]{0,60}\b(?:comput\w*|calculat\w*|measur\w*|work(?:ed)?\s+(?:it\s+|them\s+)?out|defin\w*)|(?:with|includ\w*|exclud\w*|count\w*)\b[^.?!]{0,30}\bwrit(?:e|ten)[\s-]?offs?|written[\s-]off)\b/i;
export const asksBasis = (question: string): boolean => BASIS.test(question);
/** How each company measures it, as its own report says, for the newest figure of each. */
export function howMeasured(keys: readonly string[], ledger: EvidenceLedger): Told | null {
  const said = keys.flatMap((key) => {
    const newest = [...Map.groupBy([...ledger.facts.values()].filter((f) => f.stated && f.value !== null && f.metricKeys?.[0] === key && f.company && f.periodEnd), (f) => f.company!.id).values()].map((fs) => fs.reduce((a, b) => (b.periodEnd! > a.periodEnd! ? b : a)));
    if (!newest.length) return [];
    const ways = Map.groupBy(newest, (f) => /does not say/.test(f.stated!.measuredBy ?? 'does not say') ? SILENT : f.stated!.measuredBy!);
    return [{ ids: newest.map((f) => f.id), text: [...ways].map(([how, fs], i) => `${i ? start(how) : `${start(labelOf(key))}, ${how}`}: ${list(fs.map((f) => shortName(f.company!)))}.`).join(' ') }];
  });
  return said.length ? { text: said.map((s) => s.text).join(' '), citationIds: said.flatMap((s) => s.ids) } : null;
}

const RUN = '(?:run|managed|governed)', JUDGES = new RegExp(`\\b(?:better|best|worse|worst|stronger|finer)[\\s-]+${RUN}\\b|\\b(?:which|who|say\\s+which)\\b[^.?!]{0,40}\\b(?:better|best|worst|stronger|superior)\\s*(?:one|bank|book|lender|company|franchise|management)?\\s*(?=[.?!,;]|$)`, 'i');
/** Said when the question asks for a verdict we do not give. The figures are given all the same. */
export const judgesNothing = (question: string): string | null => (JUDGES.test(question) ? 'We do not judge which is better run. The figures here are what we can show for each.' : null);

/** A company whose accounts we lack is said first, or the answer seems to be about the others only. */
export function noAccounts(companies: readonly InstrumentRef[]): string | null {
  const without = companies.filter((c) => !c.coverage), others = companies.filter((c) => c.coverage);
  return without.length && others.length ? `We do not have figures for ${list(without.map((c) => shortName(c)))}. The answer is about ${list(others.map((c) => shortName(c)))}.` : null;
}
