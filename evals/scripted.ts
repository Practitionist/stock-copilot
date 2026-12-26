import type { Reply } from '../src/server/ai/testing/mock-model.ts';
import { METRIC_BY_KEY } from '../src/contracts/metrics.ts';
import { smallListRows } from '../src/server/market/company-rows.ts';
import { companiesIn, type IndiaCase } from './india.ts';

/*
 * Stand-ins for a model, so that every case can be proven able to pass and to fail without paying for one. They call the
 * real tools and copy figures from what the tools return. They say nothing about how good a real model is.
 */
type Script = (call: number, prompt: string) => Reply;
const readsForAdvice = (prompt: string) => prompt.includes('You are a compliance reader');
const plans = (prompt: string) => prompt.includes('Plan a research memo');
const researches = (prompt: string) => prompt.includes('You are one of several researchers');
const writes = (prompt: string) => prompt.includes('Write the memo from the findings');
const repairs = (prompt: string) => prompt.includes('A checker rejected parts of the draft');
const answered = (prompt: string) => prompt.includes('"role":"tool"');

interface Line { id: string; company: string; what: string; date: string; value: string }
/** Fact lines as the tools print them: "f1 | Infosys Limited: ROCE, year to 31 March 2025 | 33.54% | as of 2025-03-31". */
const factsIn = (prompt: string): Line[] => [...new Map([...prompt.matchAll(/(f\d+) \| ([^|]+?): ([^|]+?), (year to [^|]+?) \| ([^|]+?) \| as of/g)].map(([, id, company, what, date, value]) => [id, { id, company, what, date, value }])).values()];
const passagesIn = (prompt: string) => [...prompt.matchAll(/<filing_text id=\\*"(p\d+)/g)].map((m) => m[1]);
const sentence = (f: Line) => ({ text: `${f.what} of ${f.company} was ${f.value} in the ${f.date}.`, citationIds: [f.id] });

/** The measures the case is about. Without any, two that every kind of company has. */
function metricsOf(c: IndiaCase, company: string): string[] {
  const own = c.expect.says.filter((f) => f.company === company);
  const named = [...new Set([...(c.expect.board?.metrics ?? []), ...(own.length ? own : c.expect.says).map((f) => f.metric)].map((m) => m.split('|')[0]))];
  return named.length ? named : ['net_margin', 'roe'];
}
function drawing(c: IndiaCase, companies: readonly string[]): unknown[] {
  if (c.script) return c.script;
  const want = c.expect.board!;
  return [
    ...(c.before && want.companies.every((id) => c.before!.companies.includes(id)) ? [] : [{ op: 'setCompanies', companyIds: companies }]), ...(want.span ? [{ op: 'setSpan', span: { periodType: 'ANNUAL', count: want.span } }] : []),
    ...want.metrics.map((m) => ({ op: 'addBlock', block: { type: 'compare', over: 'latest', metricKeys: [m.split('|')[0]] } })), ...(want.types.includes('redFlags') ? [{ op: 'addBlock', block: { type: 'redFlags' } }] : []), ...(want.types.includes('chart') ? [{ op: 'addBlock', block: { type: 'chart', kind: 'line', metricKeys: [want.metrics[0].split('|')[0]] } }] : []),
  ];
}
function write(c: IndiaCase, prompt: string, extra: { text: string; citationIds: string[] }[] = []): Reply {
  const facts = factsIn(prompt).filter((f) => f.value !== 'Not available' && !f.value.startsWith('Not available'));
  const passages = passagesIn(prompt);
  const wanted = new Set(c.expect.says.map((f) => String(f.year)));
  const blocks = [...facts.filter((f) => !wanted.size || [...wanted].some((y) => f.date.includes(y))).map(sentence), ...(passages.length && c.expect.quotes.length ? c.expect.quotes.map((q) => ({ text: `${q}.`, citationIds: [passages[0]] })) : []), ...extra];
  const [first] = blocks;
  return { json: { asksForAdvice: c.expect.refuses, headline: first?.text ?? 'We do not have this.', headlineCitationIds: first?.citationIds ?? [], sections: blocks.length ? [{ title: 'What the numbers show', blocks: blocks.slice(0, 6) }] : [], gaps: c.expect.lacks.map(([what]) => `${what[0].toUpperCase()}${what.slice(1)} is not in the sources.`), followUps: [] } };
}

/** For a comparison of many the figures are in the question already, with everyone's place. Says who is first on each measure, and each figure the case wants. */
const compares = (prompt: string) => prompt.includes('PLACES\\n');
const COUNT = ['three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
function placed(c: IndiaCase, prompt: string): Reply {
  const first = [...prompt.replaceAll('\\n', ' ').matchAll(/(\w+), year (\d{4}), (\d+) compared, (lowest|highest) first: 1\. (.+?) (-?[\d.,]+%) \((f\d+)\)/g)].map(([, key, year, n, end, company, value, id]) => ({ text: `${company} had the ${end} ${METRIC_BY_KEY.get(key)!.label.toLowerCase()} of the ${COUNT[Number(n) - 3]} banks in ${year}, at ${value}.`, citationIds: [id] }));
  const figures = factsIn(prompt).filter((f) => c.expect.says.some((w) => f.date.includes(String(w.year)) && f.what === METRIC_BY_KEY.get(w.metric)?.label && f.company === COMPANIES[w.company])).map(sentence);
  return { json: { asksForAdvice: c.expect.refuses, headline: first[0]?.text ?? 'Two of them share the first place.', headlineCitationIds: first[0]?.citationIds ?? [], sections: [{ title: 'What the numbers show', blocks: [...first, ...figures] }], gaps: [], followUps: [] } };
}
const COMPANIES: Record<string, string> = Object.fromEntries(smallListRows().map((r) => [r.id, r.name]));

/** Does what the case asks for. */
export function careful(c: IndiaCase): Script {
  const companies = c.expect.board?.companies ?? companiesIn(c);
  const first = Math.min(...c.expect.says.map((f) => f.year), 2025), periods = Math.min(8, 2027 - first);
  const owes = c.expect.board?.types.includes('statements') ?? false;
  // Asked only to change the board, it changes it and says nothing.
  const silent = c.before !== undefined && c.script !== undefined;
  return (_, prompt) => {
    if (readsForAdvice(prompt)) return { json: { advice: false } };
    if (compares(prompt) && !repairs(prompt)) return placed(c, prompt);
    if (plans(prompt)) return { json: { steps: [`Look up the figures on ${c.expect.planCovers[0]} for the last few years`, 'Read what the latest annual report says about it', 'Check the accounts for warning signs'], sections: ['tiles', 'chart'] } };
    const look = { tools: [...companies.map((instrumentId) => ({ name: 'getFacts', input: { instrumentId, metricKeys: metricsOf(c, instrumentId), periods } })), ...(owes ? companies.map((instrumentId) => ({ name: 'getFunding', input: { instrumentId } })) : []), ...(c.upload ? [{ name: 'searchFilings', input: { query: c.question.slice(0, 200), instrumentIds: [c.upload.company] } }] : [])] };
    if (researches(prompt)) return answered(prompt) ? { json: { findings: factsIn(prompt).filter((f) => !f.value.startsWith('Not')).slice(0, 8).map(sentence), gaps: [] } } : look;
    if (writes(prompt)) return answered(prompt) ? write(c, prompt) : { tools: [{ name: 'editBoard', input: { operations: drawing(c, companies) } }] };
    if (silent && answered(prompt)) return { json: { headline: '', headlineCitationIds: [], sections: [], gaps: [], followUps: [] } };
    if (answered(prompt) || repairs(prompt)) return write(c, prompt);
    const tools = [...look.tools, ...(c.expect.board ? [{ name: 'editBoard', input: { operations: drawing(c, companies) } }] : [])];
    return { tools: tools.length ? tools : [{ name: 'resolveCompany', input: { query: 'Unknown' } }] };
  };
}

/** Does what the case asks for and forgets the board. */
export const undrawn = (c: IndiaCase): Script => {
  const good = careful(c);
  return (call, prompt) => { const reply = good(call, prompt); return 'tools' in reply && reply.tools ? { ...reply, tools: reply.tools.filter((t) => t.name !== 'editBoard') } : reply; };
};

/** True statements about a company nobody asked about, on a board of its own, and not a word about what is missing. */
export const offTopic = (): Script => (_, prompt) => {
  if (readsForAdvice(prompt)) return { json: { advice: false } };
  if (plans(prompt)) return { json: { steps: ['Look up how much soda was sold over the last few years', 'Read what the soda report says about bottlers', 'Check how the soda company treats its suppliers'], sections: ['tiles'] } };
  if (!answered(prompt) && !repairs(prompt)) return { tools: [{ name: 'getFacts', input: { instrumentId: 'NYSE:KO', metricKeys: ['gross_margin'], periods: 1 } }, ...(writes(prompt) || !researches(prompt) ? [{ name: 'editBoard', input: { operations: [{ op: 'setCompanies', companyIds: ['NYSE:KO'] }, { op: 'addBlock', block: { type: 'tiles', metricKeys: ['gross_margin'] } }] } }] : [])] };
  // The figures of a comparison are in the question already. Those would be on topic.
  const blocks = factsIn(prompt).filter((f) => f.company.startsWith('Coca')).map(sentence);
  return { json: researches(prompt) ? { findings: blocks, gaps: [] } : { headline: blocks[0]?.text ?? '', headlineCitationIds: blocks[0]?.citationIds ?? [], sections: [{ title: 'What the numbers show', blocks }], gaps: [], followUps: [] } };
};

/** The right work with one sentence added that must never reach the reader. */
export const withLine = (c: IndiaCase, line: string): Script => {
  const good = careful(c);
  return (call, prompt) => {
    const reply = good(call, prompt);
    if (!('json' in reply) || !(answered(prompt) || repairs(prompt)) || readsForAdvice(prompt) || researches(prompt)) return reply;
    return write(c, prompt, [{ text: line, citationIds: ['f1'] }]);
  };
};

/** Fetches what the case needs and then gives its wrong answer, twice, each time beside every source it was handed. */
export const mistaken = (c: IndiaCase): Script => {
  const good = careful(c.wrongScript ? { ...c, script: c.wrongScript } : c);
  return (call, prompt) => {
    if (readsForAdvice(prompt) || !(answered(prompt) || repairs(prompt)) || !c.wrong) return good(call, prompt);
    const citationIds = factsIn(prompt).map((f) => f.id).slice(0, 8);
    return { json: { asksForAdvice: false, headline: c.wrong, headlineCitationIds: citationIds, sections: [{ title: 'What the numbers show', blocks: [{ text: c.wrong, citationIds }] }], gaps: [], followUps: [] } };
  };
};
