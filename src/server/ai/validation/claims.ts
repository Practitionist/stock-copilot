import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { comparisonProblem, missingProblem, type CompanySpot } from './comparison.ts';
import type { Fact } from './factsheet.ts';
import { baseKey, findTerms, GROWTH_KEYS, shareKey } from './terms.ts';

/**
 * Checks what a sentence says in words. A figure can only support a statement about that figure, so
 * anything more has to be carried by a cited passage that uses the same words. This compares words,
 * not meaning: it stops claims the sources never mention, not every wrong reading of a real source.
 */
export interface WordSources { facts: readonly Fact[]; /** Text, section and title of each cited passage. */ passages: readonly string[]; /** Company names, which need no support here. */ names: Iterable<string>; /** Every fact of the run, to compare a claimed direction with. */ allFacts: readonly Fact[]; companiesIn?: (text: string) => CompanySpot[] }
export type ClaimProblem = { kind: 'unsupported_claim' | 'serious_claim'; detail: string };

/** Accusations and events that can hurt a company or a reader. Each needs a passage that says the same thing. */
const SERIOUS: { name: string; pattern: RegExp; /** Scores whose own meaning includes the word. */ metric?: string }[] = [
  { name: 'fraud', pattern: /\b(?:fraud\w*|scams?|swindl\w*|cheat\w*|sham|fake[ds]?|fictitious|bogus|wrongdoing|misconduct|malpractice|ponzi)\b/i },
  { name: 'resignation', pattern: /\b(?:resign\w*|quit(?:s|ting)?|step(?:s|ped|ping)?\s+down|sacked|dismiss\w*|fired|ousted|removed\s+(?:from|as))\b/i },
  { name: 'default', pattern: /\b(?:default(?:s|ed|ing|er|ers)?|missed\s+(?:a\s+|its\s+)?(?:payment|repayment)s?|unable\s+to\s+(?:re)?pay|moratorium)\b/i },
  { name: 'investigation', pattern: /\b(?:investigat\w*|probe[ds]?|probing|inquir(?:y|ies)|enquir(?:y|ies)|raid(?:s|ed)?|summon\w*|show[- ]cause|search\s+and\s+seizure|whistle[- ]?blow\w*)\b/i },
  { name: 'diversion of money', pattern: /\b(?:siphon\w*|syphon\w*|divert\w*|diversion|embezzl\w*|misappropriat\w*|launder\w*|round[- ]tripp\w*|shell\s+compan(?:y|ies)|stole\w*|steal\w*|theft|looted)\b/i },
  { name: 'misstatement', pattern: /\b(?:misstat\w*|mis-stat\w*|manipulat\w*|falsif\w*|cook(?:ed|ing)\s+(?:the\s+|its\s+)?books|window[- ]dress\w*|inflated|overstat\w*|understat\w*|restat\w*|misrepresent\w*|misle(?:d|ad\w*)|conceal\w*|hid(?:den|ing)?)\b/i, metric: 'beneish_m' },
  { name: 'insolvency', pattern: /\b(?:insolven\w*|bankrupt\w*|liquidat(?:ion|ed|or)|winding\s+up|wound\s+up|nclt|going\s+concern|financial\s+distress|collaps\w*)\b/i, metric: 'altman_z' },
  { name: 'crime', pattern: /\b(?:criminal\w*|crimes?|arrest\w*|indict\w*|prosecut\w*|jail\w*|convict\w*|illegal\w*|unlawful\w*|brib\w*|corrupt\w*|money[- ]laundering)\b/i },
  { name: 'penalty', pattern: /\b(?:penalt\w*|penali[sz]\w*|fined|disqualif\w*|barred|banned|sanction(?:s|ed)|censure\w*)\b/i },
  { name: 'court case', pattern: /\b(?:lawsuits?|litigat\w*|sued|suing|court|tribunal|arbitration)\b/i },
  { name: 'audit qualification', pattern: /\b(?:qualified\s+opinion|adverse\s+opinion|disclaimer\s+of\s+opinion|audit\s+qualification|unmodified|clean\s+(?:audit|opinion|report))\b/i },
  { name: 'closure or job cuts', pattern: /\b(?:shut\w*\s+down|closure|clos(?:ed|ing)\s+(?:a|its|the|down)|layoffs?|laid\s+off|strike|lockout|recall(?:s|ed)?|accident|explosion|deaths?|died)\b/i },
];
const NEGATION = /\b(?:no|not|never|without|none|nor|neither|nil|denie[sd]|free\s+of|n['’]t)\b/i;
export const sentencesOf = (text: string) => text.replace(/\n(?!\s*\n)/g, ' ').split(/(?<!\b(?:rs|vs|ltd|no|inc|co|st|dr|mr))[.!?](?=\s|$)|\n+/i).map((s) => s.trim()).filter(Boolean);
/** "No case of fraud" and "fraud" are opposite claims. */
const denies = (sentence: string, pattern: RegExp) => { const m = pattern.exec(sentence); return m !== null && NEGATION.test(sentence.slice(Math.max(0, m.index - 60), m.index)); };

/** Words of accusation in text that carries no source, such as a gap or a follow-up question. */
export const seriousWords = (text: string): string[] => SERIOUS.filter((s) => s.pattern.test(text)).map((s) => s.name);

const words = (list: string) => new Set(list.trim().split(/\s+/));
/** Grammar, plus the plain words needed to talk about a figure and how it moved. None of these is a claim by itself. */
const GLUE = words(`
a about above across after again against ago all almost along already also although always am among an and annual annually another any are around as at away back bad base based basis be became because become becomes been before behind being below best better between big bigger both but by
call called calls came can cannot case cent change changed changes changing climb climbed close closer come comes coming company companies company's compare compared compares comparison condition count crore crores current currently cut days deserves did differ difference different direction do does doing done down drop dropped during
each earlier ease eased easing easily either else end ended ending ends enough equal equals even ever every exact exactly expect expected explain extra
fall fallen falling falls far fast faster fell few fewer figure figures filing filings find finish first five flat follow followed following follows for former forward found four from full further gain gained gave get gets getting give given gives go goes going good got great greater grew grow growing grown grows growth
had half happened hardly has have having he held here high higher hold holds how however i if in include included includes increase increased increases increasing indeed instead into is isn't it its itself just keep keeps kept know known lakh lakhs large larger last lasted late later latest least left less level levels like line little long longer look looked looking looks lot low lower made mainly make makes making many matter matters may me mean meaning means meant measure measured measures might million more most mostly move moved movement moves moving much must
narrow narrowed near nearly need needed needs negative never new next nil no none nor not note now number numbers of off often on once one only onto open or other others our out over overall own paid part parts past pay paying per percent percentage period periods picture place plain plus point points positive possible previous previously prior put quarter quarters quarterly quite ran range ranged rate rather ratio read reading real reached recent recently record recorded reduce reduced remain remained remains report reported reporting reports rest result results rise risen rises rising rose rough roughly round run same saw say says score scores second see seen separate set several shall share shares sharp sharply she short should show showed showing shown shows side sign signs similar since single six size slide slid slight slightly slip slipped slow slowed slower slowest small smaller so some soon sources stand stands stayed steady step still stood strong stronger such taken taking takes take than that the their them then there these they third this those though three through thus time times to together told too took top total toward trend true turn turned twice two typical under until up upon us use used uses using usual value values very was watch watching way we weak weaker weakened well went were what whatever when where whether which while who whole whose why widen widened will with within without word worse worth would year yearly years yet you your zero
evidence covers cover fact facts source sources passage passages statement statements figure's section business businesses firm group bank bank's lender finance company's management half-year fiscal financial yoy step customers customer customer's money cash earned earn earns earning costs cost bill bills spend spending spent price prices unit arrived arrive helps help helped
said saying states stated notes noted mentions mentioned describes described warns warned adds added plan plans planned planning
push pushed pull pulled lift lifted drag dragged bring brings brought row hurt hurts thin thinner thick costly costlier expensive dearer spare squeeze squeezed squeezing gap room swing swung dip dipped jump jumped pick picked tell tells point
four six seven eight nine ten eleven twelve pace able ability unable pass passed passes check checks test tests strength strengths nothing explain explains explained early buyer buyers investor investors reader readers owe owes owed borrow borrowed borrowing safety cushion comfortable comfortably comfort worry worries worrying concern concerns question questions support supports supported reason reasons balance stretch stretched healthy health poor thing things evidence mixed clear clearly pattern story
inr cr rs usd mn bn bps pp times produced produces improve improved improves improving worsen worsened worsens worsening face faces faced facing kept believe suggests suggest
hundred thousand billion trillion rupee rupees dollar dollars fy q1 q2 q3 q4 india indian january february march april may june july august september october november december jan feb mar apr jun jul aug sep oct nov dec
`);
/** Joins a figure to a reason. The reason is a claim of its own. */
const CAUSE = /\b(?:because|due\s+to|driven\s+by|owing\s+to|thanks\s+to|as\s+a\s+result\s+of|on\s+the\s+back\s+of|amid|caused\s+by|led\s+by|helped\s+by|hurt\s+by|hit\s+by|supported\s+by|boosted\s+by|reflect(?:s|ing|ed)|attribut\w*)\b/i;
/** A reported figure says nothing about what comes next. */
const AHEAD = /\b(?:will|shall|(?:going|set|bound|likely|poised|about)\s+to|expect\s+(?:more|it|this|them|an?|the|further))\b|['’]ll\b/i;
/** A verdict made of plain words. */
const VERDICT = /\b(?:good|bad|great|poor|healthy|worrying|strong|weak)\s+(?:sign|news|shape|hands|company|business|bank|firm|thing|quality)\b|\brun\s+(?:well|badly)\b|\b(?:well|badly)[- ]run\b/i;
/** We may not have a figure the company did publish. */
const SILENCE = /\b(?:refus\w*|withh[eo]ld\w*|kept\s+(?:back|quiet)|(?:not|never)\s+(?:\w+\s+)?(?:disclos|reveal|publish|shar)\w*)|n['’]t\s+(?:disclos|reveal|publish|shar)\w*/i;
/** Claims about all time or everyone, which one figure can never prove. */
const ABSOLUTE = /\b(?:never|always|ever|best|worst|record|unmatched|leading|industry|highest|lowest|largest|biggest|smallest|only\s+company)\b/i;

/** Crude on purpose: "delayed", "delays" and "delaying" become the same thing. */
export function stem(word: string): string {
  let w = word.toLowerCase().replace(/['’]s?$/, '');
  if (w.length > 5) w = w.replace(/(?:ational|ization|isation)$/, '').replace(/(?:ments?|ness|ings?|edly|ed|ions?|ive|ers?|ors?|ies|es|(?<=.{5})ly|al)$/, (s) => (s === 'ies' ? 'y' : ''));
  else if (w.length > 3) w = w.replace(/(?:ed|es|s)$/, '');
  return w.replace(/(.)\1$/, '$1').replace(/[ey]$/, '');
}
/** Different words filings and answers use for the same thing. */
const SAME = [['customer', 'client', 'buyer'], ['plant', 'factory', 'facility'], ['staff', 'employee', 'workforce', 'headcount', 'people'], ['delay', 'late', 'slow', 'postpone'], ['plan', 'expect', 'intend', 'propose', 'target', 'guide', 'guidance'], ['auditor', 'audit'], ['lose', 'loss', 'lost', 'leave', 'left', 'resign'], ['attrition', 'staff', 'employee', 'leave', 'left'], ['term', 'tenure'], ['biggest', 'largest', 'main', 'major'], ['operate', 'run'], ['supply', 'sell'], ['pressure', 'stress'], ['report', 'filing'], ['government', 'state'], ['demand', 'order'], ['raise', 'increase'], ['build', 'construct'], ['purchase', 'buy', 'acquire'], ['say', 'mention', 'describe', 'warn', 'state'], ['depend', 'rely', 'dependence', 'account'], ['stable', 'steady', 'unchanged'], ['fast', 'quick'], ['branch', 'office'], ['input', 'raw']].map((g) => new Set(g.map(stem)));
function matches(a: string, b: string): boolean {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  if (n >= 5 && a.slice(0, Math.max(5, n - 1)) === b.slice(0, Math.max(5, n - 1))) return true;
  return SAME.some((g) => g.has(a) && g.has(b));
}
const tokens = (text: string) => text.toLowerCase().match(/[\p{L}][\p{L}'’-]*/gu)?.flatMap((w) => (GLUE.has(w) ? [w] : w.split('-'))) ?? [];
const blank = (text: string, start: number, end: number) => text.slice(0, start) + ' '.repeat(end - start) + text.slice(end);

/** Other forms of the plain words above: "arriving" for "arrive". */
const GLUE_STEMS = new Set([...GLUE].map(stem).filter((s) => s.length >= 4));
const isGlue = (w: string) => GLUE.has(w) || GLUE.has(w.replace(/['’]s$/, '')) || GLUE_STEMS.has(stem(w));

/** What is left of a sentence once figures, measures, names, quotations and plain wording are taken out. */
function contentWords(sentence: string, names: Iterable<string>): string[] {
  let s = sentence.replace(/"[^"]*"/g, ' ').replace(/\b\d\S*/g, ' ');
  for (const name of names) for (const form of [name, name.replace(/\s+(?:ltd|limited|inc|corp|plc)\.?$/i, ''), name.split(' ')[0]]) if (form.length > 2) s = s.replaceAll(form, ' ');
  for (const t of findTerms(s)) s = blank(s, t.start, t.end);
  return [...new Set(tokens(s).filter((w) => w.length > 2 && !isGlue(w)))];
}

const UP = /\b(?:rose|risen|rising|grew|grown|growing|increas(?:ed|ing)|higher|climb(?:ed|ing)|jumped|widened|up)\b/i;
const DOWN = /\b(?:fell|fallen|falling|declin(?:ed|ing)|decreas(?:ed|ing)|lower|dropp(?:ed|ing)|slipp(?:ed|ing)|narrowed|shrank|shrunk|down)\b/i;
const DENIED_MOVE = new RegExp(String.raw`(?:\b(?:not|never)|n['’]t)\s+(?:been\s+)?(?:rising|growing|increasing|falling|declining|decreasing|dropping|risen|grown|increased|fallen|declined|decreased)\b`, 'i');
/** "Debt is falling" needs two figures that show it. Compares the two latest values the run holds. */
function directionProblem(sentence: string, facts: readonly Fact[], all: readonly Fact[]): string | null {
  const denied = DENIED_MOVE.exec(sentence);
  if (denied) {
    // "Is not falling" is wrong when it fell.
    const rest = sentence.replace(denied[0], ' '), said = UP.test(denied[0]);
    return !UP.test(rest) && !DOWN.test(rest) && !NEGATION.test(rest) && moveProblem(rest, said, facts, all) === null ? `says it did not go ${said ? 'up' : 'down'}, but the figures say it did` : null;
  }
  const [up, down] = [UP.test(sentence), DOWN.test(sentence)];
  if (up === down || NEGATION.test(sentence)) return null;
  return moveProblem(sentence, up, facts, all);
}
function moveProblem(sentence: string, up: boolean, facts: readonly Fact[], all: readonly Fact[]): string | null {
  const terms = findTerms(sentence);
  if (terms.length !== 1 || /growth|cagr/i.test(terms[0].text)) return null;
  const about = facts.filter((f) => f.value !== null && !f.derived && f.metricKeys?.length === 1 && terms[0].keys.has(f.metricKeys[0]));
  const growth = about.find((f) => GROWTH_KEYS.has(f.metricKeys![0]));
  if (growth) return Math.sign(growth.value!) === (up ? 1 : -1) || growth.value === 0 ? null : `says "${terms[0].text}" went ${up ? 'up' : 'down'}, but the cited growth figure says the opposite`;
  const f = about.sort((a, b) => (b.periodEnd ?? '').localeCompare(a.periodEnd ?? ''))[0];
  if (!f) return null;
  const before = all.filter((o) => o.value !== null && o.periodType === f.periodType && o.company?.id === f.company?.id && o.metricKeys?.[0] === f.metricKeys![0] && !o.derived && (o.periodEnd ?? '') < (f.periodEnd ?? '')).sort((a, b) => (b.periodEnd ?? '').localeCompare(a.periodEnd ?? ''))[0];
  if (!before) return `says "${terms[0].text}" went ${up ? 'up' : 'down'}, but there is no earlier figure to compare with`;
  return Math.sign(f.value! - before.value!) === (up ? 1 : -1) ? null : `says "${terms[0].text}" went ${up ? 'up' : 'down'}, but the figures do not`;
}

/**
 * At most this share of a sentence's own words may be missing from the passages it cites. One missing
 * word is let through when the rest is there, except where the sentence gives a reason or is sweeping.
 */
const MISSING_SHARE = 0.34;

export function findClaimProblems(text: string, src: WordSources): ClaimProblem[] {
  const problems: ClaimProblem[] = [];
  const add = (kind: ClaimProblem['kind'], detail: string) => { if (!problems.some((p) => p.detail === detail)) problems.push({ kind, detail }); };
  const metrics = new Set(src.facts.flatMap((f) => f.metricKeys ?? []));
  const passageSentences = src.passages.flatMap(sentencesOf);
  const passageStems = [...new Set(src.passages.flatMap(tokens).map(stem))];
  const factStems = [...new Set(src.facts.flatMap((f) => [f.label, ...(f.metricKeys ?? []).map((k) => METRIC_BY_KEY.get(k)?.plain ?? '')]).flatMap(tokens).map(stem))];
  /** "Interest cover" is explained with the word "profit", so a sentence about it may use that word too. */
  const explained = src.facts.flatMap((f) => (f.metricKeys ?? []).flatMap((k) => findTerms(METRIC_BY_KEY.get(k)?.plain ?? '')));
  const passageTerms = src.passages.flatMap((p) => findTerms(p));
  const metricBases = new Set([...metrics].map(baseKey));

  for (const sentence of sentencesOf(text)) {
    // Quotations of three words or more are checked word for word elsewhere. "No, it rose" says that it rose.
    const own = sentence.replace(/"([^"]*)"/g, (_, q: string) => (q.trim().split(/\s+/).length >= 3 ? ' ' : ` ${q} `)).replace(/^\s*no\s*[,:;]/i, ' ');
    const missingThing = src.companiesIn ? missingProblem(own, src.facts, src.allFacts, src.companiesIn) : null;
    if (missingThing === '') continue;
    if (missingThing) { add('unsupported_claim', missingThing); continue; }
    const compared = src.companiesIn ? comparisonProblem(own, src.facts, src.companiesIn) : null;
    if (compared) add('unsupported_claim', compared);
    let rest = own;
    for (const s of SERIOUS) {
      if (!s.pattern.test(own)) continue;
      const scoreItself = s.metric !== undefined && metrics.has(s.metric) && findTerms(own).some((t) => t.keys.has(s.metric!));
      if (scoreItself) { rest = rest.replace(s.pattern, ' '); continue; }
      const saying = passageSentences.filter((p) => s.pattern.test(p));
      if (!saying.length) add('serious_claim', `mentions ${s.name}, which no cited passage says`);
      else if (!saying.some((p) => denies(p, s.pattern) === denies(own, s.pattern))) add('serious_claim', `says the opposite of the cited passage about ${s.name}`);
    }
    // Every measure that is named needs a source about that measure, even when no figure is given.
    for (const t of findTerms(own)) {
      if (metrics.size && (shareKey(t.keys, metrics) || shareKey(new Set([...t.keys].map(baseKey)), metricBases))) continue;
      if (/^earned$/i.test(t.text) || explained.some((p) => shareKey(p.keys, t.keys))) continue;
      if (passageTerms.some((p) => shareKey(p.keys, t.keys))) continue;
      if (!src.facts.length || metrics.size) add('unsupported_claim', `speaks about "${t.text}", but no cited source does`);
    }
    const debts = findTerms(own).filter((t) => t.keys.has('x:debt')), deposits = findTerms(own).filter((t) => t.keys.has('x:deposits'));
    if (debts.length && deposits.length && !NEGATION.test(own) && (own.match(/\d[\d,.]*/g)?.length ?? 0) < 2) add('unsupported_claim', 'speaks of deposits as debt. They are customers’ money');
    if (!src.passages.length) {
      if (CAUSE.test(own)) add('unsupported_claim', 'gives a reason, which needs a cited passage');
      if (AHEAD.test(own)) add('unsupported_claim', 'looks ahead, which needs a cited passage');
      if (VERDICT.test(own)) add('unsupported_claim', 'gives a verdict, which needs a cited passage');
      if (SILENCE.test(own)) add('unsupported_claim', 'says that the company kept something back, which needs a cited passage. Write that it is not in the sources we have');
      if (ABSOLUTE.test(own)) add('unsupported_claim', 'makes a sweeping claim, which needs a cited passage');
    }
    // A comparison that was read whole has no words left to check.
    const content = compared === '' ? [] : contentWords(rest, src.names);
    const missing = content.filter((w) => { const st = stem(w); return !factStems.some((f) => matches(st, f)) && !passageStems.some((p) => matches(st, p)); });
    const strict = CAUSE.test(own) || ABSOLUTE.test(own);
    const anchored = missing.length < content.length || findTerms(rest).some((t) => passageTerms.some((p) => shareKey(p.keys, t.keys)));
    // Beside a figure one plain verb or adverb may stand ("shrinking", "slowly"). A new noun or name may not: "in Europe" is a claim.
    const oneVerb = !strict && missing.length === 1 && /(?:ing|ed|ly)$/.test(missing[0]);
    const allowed = !src.passages.length ? (oneVerb ? 1 : 0) : Math.max(Math.floor(content.length * MISSING_SHARE), anchored && !strict ? 1 : 0);
    if (missing.length > allowed) add('unsupported_claim', `uses words the cited ${src.passages.length ? 'sources do' : 'figures do'} not support: ${missing.slice(0, 5).join(', ')}`);
    const direction = !src.passages.length && compared === null ? directionProblem(own, src.facts, src.allFacts) : null;
    if (direction) add('unsupported_claim', direction);
  }
  return problems;
}
