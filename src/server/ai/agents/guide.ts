import type { Answer } from '../../../contracts/copilot.ts';
import type { InstrumentRef } from '../../../contracts/company.ts';
import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import { list } from '../../../lib/board/rules.ts';
import { shortName } from '../../../features/company/name.ts';
import { displayValue, periodLabel } from '../evidence/format.ts';
import { inAskedOrder, topicMetrics } from '../evidence/topics.ts';
import { addMetrics } from '../tools/market-tools.ts';
import { checkText } from '../validation/answer.ts';
import { companyFinder } from '../validation/binding.ts';
import { DOWN_WORDS, UP_WORDS } from '../validation/direction.ts';
import type { Fact } from '../validation/factsheet.ts';
import { clausesOf } from '../validation/missing.ts';
import { sentencesOf } from '../validation/sentences.ts';
import { owner, sayFacts, small } from '../validation/settle.ts';
import type { CopilotSession } from './session.ts';

/** A part that tells what not to use names a measure without asking for it. "Leave growth for last" does ask. */
const NOT_ASKED = /\b(?:leave\s+out|do\s+not|don['’]t|never|avoid|skip|ignore|without|instead\s+of|in\s+place\s+of|rather\s+than)\b.*$/i;
const DIRECTION = /\b(?:(?:went|gone|going|go|goes|moved?)\s+(?:up|down)|up\s+or\s+down|r(?:ose|ising|ises?)|f(?:ell|alling|alls?)|grow(?:s|ing)?|shrink(?:s|ing)?|direction|chang(?:e[ds]?|ing)|improv\w+|worse\w*|(?:more|less|higher|lower|longer)\b.*\bthan\s+(?:before|last))\b/i;
const MOVED = new RegExp(`\\b(?:${UP_WORDS}|${DOWN_WORDS}|(?:went|moved)\\s+(?:up|down)|higher|lower|unchanged|did\\s+not\\s+change)\\b`, 'i');

const labelOf = (key: string) => small(METRIC_BY_KEY.get(key)!.label.replace(/\s*\([^)]*\)/g, ''));
/** "Debt is repaid with cash, not with profit" speaks of profit and asks for none. These two words need more than a mention. */
const ONLY_MENTIONED: Record<string, RegExp> = { net_income: /\bnet\s+(?:profits?|income)\b|\b(?:look\s+at|start\s+with|compare|show|give)\s+(?:the\s+)?(?:profits?|earnings)\b(?!\s+growth)/i, revenue: /\brevenue\b(?!\s+growth)|\b(?:look\s+at|start\s+with|compare|show|give)\s+(?:the\s+)?(?:sales|turnover)\b(?!\s+growth)/i };

export interface GuidePoint { key: string; /** The guide wants to know which way it went. */ direction: boolean }
/** The measures a guide asks for, in its own order. Whatever else it says is for the model alone: code cannot tell whether that was done. */
export function guidePoints(body: string, entityType: InstrumentRef['entityType']): GuidePoint[] {
  const points = new Map<string, GuidePoint>();
  for (const s of sentencesOf(body.replace(/\n+/g, ' '))) {
    const asked = s.replace(NOT_ASKED, '').replace(/\b(sales|revenue|profit)s?\s+(?:is|are)\s+growing\b/gi, '$1 growth'), direction = DIRECTION.test(asked);
    for (const key of inAskedOrder(asked, topicMetrics(asked, entityType).asked)) if (ONLY_MENTIONED[key]?.test(asked) ?? true) points.set(key, { key, direction: direction || (points.get(key)?.direction ?? false) });
  }
  return [...points.values()];
}
const REPORTS = /\b(?:reports?|filings?)\b[^.]*\b(?:quote|say|says|talks?|mentions?)\b|\bquote\b[^.]*\b(?:reports?|filings?)\b/i;
/** With more companies than this the answer is a comparison, and has a shape of its own. */
const MOST = 2;

/** Which way it went, in words that hold for these two figures. */
function inWords([now, before]: Fact[]): { text: string; citationIds: string[] } | null {
  if (now?.value == null || before?.value == null) return null;
  const say = (f: Fact) => displayValue(f.value, f.unit, f.currency), when = (f: Fact) => periodLabel('ANNUAL', f.periodEnd!), what = `${owner(now)} ${labelOf(now.metricKeys![0])}`, citationIds = [now.id, before.id];
  if (now.value === before.value) return { text: `${what} did not change: ${say(now)} in the ${when(now)} and in the ${when(before)}.`, citationIds };
  return { text: `${what} ${now.value > before.value ? 'rose' : 'fell'} to ${say(now)} in the ${when(now)}, from ${say(before)} in the ${when(before)}.`, citationIds };
}

/**
 * A model that is given a longer guide quietly drops parts of it. So each measure the guide names is looked for in the
 * answer. What is not there is added from our own figures, and what we do not have is named.
 */
export async function followGuide(answer: Answer, session: CopilotSession): Promise<{ answer: Answer; notes: string[] }> {
  const { input, ledger, deps } = session, { lens } = input;
  if (!lens || input.many || input.documents?.length) return { answer, notes: [] };
  const uses = [{ text: answer.headline, citationIds: answer.headlineCitationIds }, ...answer.sections.flatMap((s) => s.blocks)];
  const about = input.instruments.length ? input.instruments : input.named?.length ? input.named : (await Promise.all([...new Set(uses.flatMap((u) => u.citationIds).flatMap((id) => ledger.facts.get(id)?.company?.id ?? []))].map((id) => deps.market.getInstrument(id)))).filter((i) => i !== null);
  if (!about.length || about.length > MOST) return { answer, notes: [] };
  const find = companyFinder(ledger.companies.values()), notes: string[] = [], added: Answer['sections'][number]['blocks'] = [];
  for (const company of about) {
    const who = shortName(company), absent: string[] = [];
    const saidMissing = (key: string) => [...uses.map((u) => u.text), ...answer.gaps].flatMap(sentencesOf).flatMap((s) => clausesOf(s, find)).some((c) => c.missing && c.key === key && (!c.who.length || c.who.some((w) => w.id === company.id)));
    const wanted = guidePoints(lens.body, company.entityType).filter(({ key, direction }) => !saidMissing(key) && !uses.some((u) => {
      const own = u.citationIds.flatMap((id) => ledger.facts.get(id) ?? []).filter((f) => f.value !== null && f.company?.id === company.id && f.metricKeys?.length === 1 && f.metricKeys[0] === key);
      return own.length > 0 && (!direction || (new Set(own.map((f) => f.periodEnd)).size > 1 && MOVED.test(u.text)));
    }));
    if (!wanted.length) continue;
    // One look-up more or less must not cost the reader the answer.
    const facts = await addMetrics(session, company, wanted.map((w) => w.key), 'ANNUAL', 2).then((r) => r.facts, () => null);
    if (!facts) { notes.push(`The guide also asks for ${list(wanted.map((w) => labelOf(w.key)))}. We could not look that up just now.`); continue; }
    for (const { key } of wanted) {
      const own = facts.filter((f) => f.metricKeys?.[0] === key && f.value !== null);
      const told = [inWords(own), own.length ? sayFacts(own, { measures: 1, years: 2 }, ledger.facts.values()) : null].find((t) => t && !checkText({ where: '', ...t, requireCitation: true }, ledger).length);
      if (told) added.push(told); else absent.push(labelOf(key));
    }
    if (absent.length) notes.push(`The guide also asks for ${list(absent)}. We do not have ${absent.length === 1 ? 'that figure' : 'those figures'} for ${who}.`);
  }
  if (REPORTS.test(lens.body) && !uses.some((u) => u.citationIds.some((id) => ledger.passages.has(id)))) {
    const read = (await Promise.all(about.map((i) => deps.filings.listFilings(i.id, input.userId).catch(() => [])))).flat().some((f) => f.status === 'INDEXED' || f.status === 'PARSED'), names = list(about.map((i) => shortName(i)));
    notes.push(read ? `The guide also asks for the words of a report. This answer quotes none: nothing in the reports of ${names} that we read was used.` : `The guide also asks for the words of a report. We have no report of ${names} that we can read.`);
  }
  if (!added.length) return { answer, notes };
  const title = 'What the numbers show', at = answer.sections.findIndex((s) => s.title === title);
  return { answer: { ...answer, sections: at < 0 ? [...answer.sections, { title, blocks: added }] : answer.sections.map((s, i) => (i === at ? { ...s, blocks: [...s.blocks, ...added] } : s)) }, notes };
}
