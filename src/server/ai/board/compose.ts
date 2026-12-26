import type { BlockContent, Board, BoardCompany, BoardOperation, BoardPassage, BoardSpan } from '../../../contracts/board.ts';
import { BOARD_LIMITS } from '../../../contracts/board.ts';
import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import type { PlanSection } from '../../../contracts/plan.ts';
import { applyOperations } from '../../../lib/board/reduce.ts';
import { applies, autoTitle, companiesOf, briefLabel, list, newBoard, type Companies } from '../../../lib/board/rules.ts';
import { inAskedOrder, isRiskQuestion, overviewMetrics, topicMetrics } from '../evidence/topics.ts';
import { asksWhatLenderOwes } from '../evidence/lender-debt.ts';
import { boardTitle } from './title.ts';
import { parseScreenByRules } from '../screen/rules.ts';

/** Measures we hold a yearly figure for, by company. A chart we know to be empty is not worth its place. */
export type Held = ReadonlyMap<string, ReadonlySet<string>>;

const NUMBER: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };
const COUNT = `(\\d{1,2}|${Object.keys(NUMBER).join('|')})`;
export const SPAN = new RegExp(`(?:the\\s+)?(?:last\\s+|past\\s+|previous\\s+)?${COUNT}\\s*-?\\s*(years?|yrs?|saa?l|quarters?|qtrs?)(?:\\s+of\\s+(?:history|data|figures))?`, 'i');
const A_LIFE = /\b(?:(?:twenty|thirty|forty|fifty|sixty)[\s-](?:one|two|three|four|five|six|seven|eight|nine)\s+years?\b|(?:\d{1,2}|\w+)\s+years?(?=\s+(?:in\s+(?!a\s+(?:chart|table|graph))|of\s+(?:my|service|experience|work)|as\s+an?\b|with\s+(?:the\s+)?bank)))/gi;
export function spanIn(text: string): BoardSpan | null {
  // "Thirty-two years in banking" is how long somebody worked, and no span of figures.
  const m = SPAN.exec(text.replace(A_LIFE, ' '));
  return m ? { count: NUMBER[m[1].toLowerCase()] ?? Number(m[1]), periodType: /^q/i.test(m[2]) ? 'QUARTER' : 'ANNUAL' } : null;
}
const inRange = (s: BoardSpan | null) => (s && s.count >= BOARD_LIMITS.minPeriods && s.count <= BOARD_LIMITS.maxYears ? s : null);

const unitOf = (key: string) => METRIC_BY_KEY.get(key)?.unit;
const MARGINS = ['gross_margin', 'operating_margin', 'net_margin'];

/** Charts over time that these companies can share: one unit, one currency, and measures that mean something for each. */
export function chartsFor(keys: readonly string[], companies: readonly BoardCompany[], board: Pick<Board, 'companyIds'>): BlockContent[] {
  const only = (cs: readonly BoardCompany[]) => (cs.length === board.companyIds.length ? {} : { companyIds: cs.map((c) => c.id) });
  const chart = (metricKeys: string[], cs: readonly BoardCompany[]): BlockContent => ({ type: 'chart', kind: unitOf(metricKeys[0]) === 'currency' ? 'bars' : 'line', metricKeys, ...only(cs) });
  const fits = (key: string) => companies.filter((c) => applies(METRIC_BY_KEY.get(key)!, c));
  const known = keys.filter((k) => METRIC_BY_KEY.has(k) && fits(k).length);
  if (companies.length === 1) {
    // Amounts read well together, and so do shares of sales. Days, scores and ratios each have a scale of their own.
    const groups = Map.groupBy(known, (k) => (unitOf(k) === 'currency' ? 'amounts' : MARGINS.includes(k) ? 'margins' : unitOf(k) === 'percent' ? 'percent' : k));
    return [...groups.values()].map((g) => chart(g.slice(0, BOARD_LIMITS.chartMetrics), companies));
  }
  return known.flatMap((key) => (unitOf(key) === 'currency' ? [...Map.groupBy(fits(key), (c) => c.accountsCurrency).values()].map((cs) => chart([key], cs)) : [chart([key], fits(key))]));
}

const STATEMENTS: [RegExp, 'income' | 'balance' | 'cash'][] = [[/\bbalance\s+sheets?\b/i, 'balance'], [/\b(?:profit\s+(?:and|&)\s+loss|p\s?&\s?l|income\s+statements?)\b/i, 'income'], [/\bcash\s?flow\s+statements?\b/i, 'cash']];
/** From this many companies on, their lines and columns no longer tell them apart, so they are put in order instead. */
export const MANY = 5;
const LENDER_TABLE = ['gross_npa', 'net_npa', 'nim', 'provision_coverage', 'capital_adequacy', 'casa', 'roa', 'roe'];
/** The year that was asked for, by measure. A measure without one is shown for the latest. */
export type Level = ReadonlyMap<string, number>;
/** Measures whose change was asked for, and the years it is counted between. Both ends are fixed, so that the chart ends where the answer does. */
export interface Moved { keys: readonly string[]; from: number; to: number }
/** The years are asked for, so each measure also gets its lines. */
const YEARLY = /\byear[\s-]+(?:by|on|over|wise)[\s-]*(?:year)?\b|\b(?:every|each)\s+year\b|\btrends?\b|\bover\s+(?:the\s+)?(?:last\s+|past\s+)?(?:\w+\s+)?(?:years|time)\b|\bpath\b|\bhar\s+saal\b/i;
const changeBlocks = ({ keys, from, to }: Moved, focus: string | null): BlockContent[] => keys.slice(0, 3).map((k) => ({ type: 'chart', kind: 'rank', metricKeys: [k], since: from, until: to, ...(focus ? { focus } : {}) }));
/** Each measure as companies in order beside its years, then one table with everything. `focus` is the company the question names. */
export function manyBlocks(keys: readonly string[], table: readonly string[], focus: string | null, change: Moved | null = null, level: Level = new Map(), yearly = false): BlockContent[] {
  const about = focus ? { focus } : {};
  return [
    ...(change ? changeBlocks(change, focus) : []),
    ...keys.slice(0, 4).flatMap((k): BlockContent[] => [{ type: 'chart', kind: 'rank', metricKeys: [k], ...(level.has(k) ? { until: level.get(k)! } : {}), ...about }, ...(focus || yearly ? [{ type: 'chart' as const, kind: 'line' as const, metricKeys: [k], ...about }] : [])]),
    ...(table.length ? [{ type: 'compare' as const, over: 'latest' as const, metricKeys: [...table].slice(0, BOARD_LIMITS.compareMetrics) }] : []),
  ];
}
/** Blocks people ask for by name. */
export function namedBlocks(text: string, companies: readonly BoardCompany[]): BlockContent[] {
  const each = (make: (companyId: string) => BlockContent) => companies.slice(0, 2).map((c) => make(c.id));
  return [
    ...STATEMENTS.filter(([p]) => p.test(text)).flatMap(([, statement]) => each((companyId) => ({ type: 'statements', companyId, statement }))),
    ...(/\b(?:money\s+flow|where\s+(?:did|does)\s+the\s+money\s+go|where\s+the\s+money\s+(?:goes|went)|sankey)\b/i.test(text) ? each((companyId) => ({ type: 'moneyFlow', companyId })) : []),
    ...(/\b(?:red\s+flags?|accounting\s+(?:checks?|quality))\b/i.test(text) && companies.length ? [{ type: 'redFlags' as const }] : []),
    ...(/\b(?:share\s+price|stock\s+price|price\s+chart|tradingview)\b/i.test(text) ? each((companyId) => ({ type: 'price', companyId })) : []),
  ];
}

/** Applies what it can, one change after another, and leaves out what the board refuses. */
function keepValid(start: Board, operations: readonly BoardOperation[], companies: Companies): BoardOperation[] {
  let board = start;
  return operations.flatMap((op) => {
    const r = applyOperations(board, [op], companies);
    if (!r.ok) return [];
    board = r.board;
    return r.operations;
  });
}

const GROWTH: Record<string, string> = { revenue: 'revenue_growth_yoy', net_income: 'profit_growth_yoy' };
const SIDE_BY_SIDE = ['revenue', 'net_income', 'revenue_growth_yoy', 'operating_margin', 'net_margin', 'roce', 'roe', 'debt_to_equity', 'ocf_to_net_income'];

/**
 * A board without a model: which blocks a question calls for, from the measures it names and the companies it is about.
 * With a board already there it adds what is missing and leaves the rest as it is. Returns nothing when nothing fits.
 */
export function composeBoard(input: { question: string; /** Named in the question or picked. */ companies: readonly BoardCompany[]; /** The one it is about, when it compares that one with a whole group. */ focus?: string | null; change?: Moved | null; level?: Level; board: Board | null; known: Companies; held: Held; passages?: readonly BoardPassage[] }): BoardOperation[] {
  const { question, board, known, held, passages = [] } = input;
  const start = board ?? newBoard('');
  const ids = [...new Set([...start.companyIds, ...input.companies.map((c) => c.id)])].slice(0, BOARD_LIMITS.companies);
  const all = ids.flatMap((id) => known.get(id) ?? []);
  const next = { companyIds: ids };
  // A follow-up that names a company is about that one. Otherwise it is about everything on the board.
  const about = input.companies.length && board ? all.filter((c) => input.companies.some((x) => x.id === c.id)) : all;
  const add = (block: BlockContent): BoardOperation => ({ op: 'addBlock', block });
  if (!all.length) return keepValid(start, screenBlock(question).map(add), known);

  const holds = (key: string) => about.some((c) => held.get(c.id)?.has(key));
  const topics = about.map((c) => topicMetrics(question, c.entityType));
  const asked = [...new Set(topics.flatMap((t) => t.asked))];
  const keys = [...new Set(topics.flatMap((t) => t.keys))];
  const risk = isRiskQuestion(question);
  // A debt ratio says little about a lender. What it owes stands in its balance sheet.
  const lenders = about.filter((c) => asksWhatLenderOwes(question, c.entityType));
  const listed = namedBlocks(question, about);
  const named = [...lenders.filter((c) => !listed.some((b) => b.type === 'statements' && b.companyId === c.id && b.statement === 'balance')).slice(0, 2).map((c): BlockContent => ({ type: 'statements', companyId: c.id, statement: 'balance' })), ...listed];
  // Nothing named, or nothing we hold: the main figures are the next best thing.
  const general = !keys.some(holds);
  const span = inRange(spanIn(question));
  const mixed = new Set(about.map((c) => c.accountsCurrency).filter(Boolean)).size > 1;
  // Amounts in two currencies say little next to each other. How fast they grow does.
  const forCharts = (list: readonly string[]) => [...new Set(list.map((k) => (mixed && GROWTH[k]) || k))].filter(holds);
  const quotes: BlockContent[] = passages.length ? [{ type: 'quotes', passages: passages.slice(0, BOARD_LIMITS.passages) }] : [];

  // Of companies whose accounts we lack a board would only say so, block after block. It is said once, with a way to add them.
  const nothing = !about.some((c) => held.get(c.id)?.size);
  const blocks: BlockContent[] = [];
  if (!board || board.blocks.length === 0) {
    const headline = general ? [...new Set([...asked, ...about.flatMap((c) => overviewMetrics(c.entityType)), 'revenue', 'roe', 'net_margin'])] : keys;
    // A measure that was asked for by name stays even without a figure, because its tile says why there is none.
    // One without a figure says why, after those that have one.
    const heldFirst = (ks: string[]) => ks.toSorted((x, y) => Number(holds(y)) - Number(holds(x)));
    const shown = heldFirst(headline.filter((k) => holds(k) || asked.includes(k)).slice(0, 6));
    if (about.length >= MANY && !named.length) {
      // Amounts of companies of every size say who is big. A question about a group is about ratios.
      const suits = (k: string) => about.every((c) => applies(METRIC_BY_KEY.get(k)!, c)), fits = (k: string) => holds(k) && suits(k) && unitOf(k) !== 'currency';
      const all = about.every((c) => c.entityType === 'BANK' || c.entityType === 'NBFC') ? LENDER_TABLE : SIDE_BY_SIDE, wanted = forCharts(inAskedOrder(question, asked)).filter(suits), main = wanted.length ? wanted : all.filter(fits).slice(0, 3);
      // What was asked for and nobody has stays in the table, which says why.
      const lost = asked.filter((k) => suits(k) && !holds(k));
      blocks.push(...manyBlocks(main, [...new Set([...main, ...lost, ...all.filter(fits)])], input.focus ?? null, input.change, input.level, YEARLY.test(question)));
    } else if (general && lenders.length === about.length) blocks.push(...named);
    else if (about.length === 1) {
      const [c] = about;
      if (shown.length) blocks.push({ type: 'tiles', metricKeys: shown });
      blocks.push(...named);
      if (general) blocks.push(...chartsFor(['revenue', 'net_income', ...MARGINS].filter(holds), about, next), ...(named.length ? [] : [{ type: 'moneyFlow' as const, companyId: c.id }, { type: 'redFlags' as const }]));
      else blocks.push(...(risk ? [{ type: 'redFlags' as const }] : []), ...chartsFor(forCharts(asked.length ? asked : keys), about, next).slice(0, 3));
    } else {
      const table = (general ? [...asked, ...SIDE_BY_SIDE] : [...asked, ...keys, ...forCharts(asked)]).filter((k) => holds(k) || asked.includes(k));
      blocks.push(...chartsFor(general ? ['operating_margin', 'net_margin', 'roe', 'revenue_growth_yoy'].filter((k) => holds(k) && about.every((c) => applies(METRIC_BY_KEY.get(k)!, c))).slice(0, 2) : forCharts(asked.length ? asked : keys), about, next).slice(0, 3));
      if (table.length) blocks.push({ type: 'compare', over: 'latest', metricKeys: heldFirst([...new Set(table)].slice(0, BOARD_LIMITS.compareMetrics)) });
      blocks.push(...named, ...(general || risk ? [{ type: 'redFlags' as const }] : []));
    }
    // A row of names says less than who is compared with how many.
    const front = all.find((c) => c.id === input.focus), kind = all.every((c) => c.entityType === 'BANK') ? 'banks' : 'companies';
    const names = all.length < MANY ? autoTitle(ids, known) : front ? `${front.short} and ${all.length - 1} other ${kind}` : `${all.length} ${kind}`;
    const brief = `${names}: ${list(inAskedOrder(question, asked).map(briefLabel))}`;
    const title = all.length >= MANY && asked.length && brief.length <= BOARD_LIMITS.title ? brief : boardTitle(question, names, { asked: all.length < MANY ? asked : inAskedOrder(question, asked), named: lenders.length ? [] : named, risk, several: about.length > 1 });
    return keepValid(start, [{ op: 'setCompanies', companyIds: ids }, { op: 'setTitle', title }, ...(span ? [{ op: 'setSpan' as const, span }] : []), ...[...(nothing ? [] : blocks), ...quotes].map(add)], known);
  }

  const onCharts = new Set(board.blocks.flatMap((b) => (b.type === 'chart' && b.since === undefined && b.until === undefined ? b.metricKeys : [])));
  const fresh = forCharts(asked.length ? asked : keys.slice(0, 2)).filter((k) => !onCharts.has(k));
  // On a board of many a new measure looks like the ones that are there: in order, and over the years with the same company in front.
  const front = board.blocks.flatMap((b) => (b.type === 'chart' && b.focus ? [b.focus] : []))[0] ?? null;
  const same = (a: BlockContent) => board.blocks.some((b) => b.type === 'chart' && a.type === 'chart' && b.since === a.since && b.until === a.until && b.kind === a.kind && b.metricKeys.join() === a.metricKeys.join() && companiesOf(b, start).length === ids.length);
  const levels = [...(input.level ?? [])].map(([k, until]): BlockContent => ({ type: 'chart', kind: 'rank', metricKeys: [k], until, ...(input.focus ?? front ? { focus: (input.focus ?? front)! } : {}) })).filter((b) => !same(b));
  if (input.change && about.length === all.length) blocks.push(...changeBlocks(input.change, input.focus ?? front).filter((b) => !same(b)));
  // Only an old year is in order there. Asked again without a year, the order of today is wanted too.
  const orders = board.blocks.flatMap((b) => (b.type === 'chart' && b.kind === 'rank' && b.since === undefined ? [b] : [])), stale = input.change ? [] : asked.filter((k) => onCharts.has(k) && !input.level?.has(k) && orders.some((b) => b.metricKeys[0] === k) && !orders.some((b) => b.metricKeys[0] === k && b.until === undefined));
  if (all.length >= MANY && about.length === all.length) blocks.push(...levels.filter((b) => 'metricKeys' in b && onCharts.has(b.metricKeys[0])), ...manyBlocks(stale, [], null).map((b) => (input.focus ?? front ? { ...b, focus: (input.focus ?? front)! } as BlockContent : b)));
  blocks.push(...named, ...(risk ? [{ type: 'redFlags' as const }] : []), ...(all.length >= MANY && about.length === all.length ? manyBlocks(fresh.filter((k) => asked.includes(k) || unitOf(k) !== 'currency').slice(0, 2), [], input.focus ?? front, null, input.level) : chartsFor(fresh, about, next).slice(0, 2)));
  const old = board.blocks.find((b) => b.type === 'quotes');
  return keepValid(start, [
    ...(ids.length > board.companyIds.length ? [{ op: 'setCompanies' as const, companyIds: ids }] : []), ...(span ? [{ op: 'setSpan' as const, span }] : []),
    ...blocks.map(add), ...(quotes.length && old ? [{ op: 'updateBlock' as const, blockId: old.id, block: quotes[0] }] : quotes.map(add)),
  ], known);
}

/** The parts of the board that an approved plan names and that are not there yet. What the board refuses, or what we have nothing for, is left out. */
export function plannedParts(input: { sections: readonly PlanSection[]; companies: readonly BoardCompany[]; board: Board | null; known: Companies; held: Held; passages?: readonly BoardPassage[] }): BoardOperation[] {
  const { sections, known, held, passages = [] } = input, start = input.board ?? newBoard('');
  const ids = [...new Set([...start.companyIds, ...input.companies.map((c) => c.id)])].slice(0, BOARD_LIMITS.companies), about = ids.flatMap((id) => known.get(id) ?? []);
  const holds = (k: string) => about.some((c) => held.get(c.id)?.has(k)), main = [...new Set([...about.flatMap((c) => overviewMetrics(c.entityType)), 'roe', 'net_margin'])].filter(holds), first = about.slice(0, 2);
  const make: Record<PlanSection, () => BlockContent[]> = {
    tiles: () => (main.length ? [{ type: 'tiles', metricKeys: main.slice(0, 6) }] : []), chart: () => chartsFor(main, about, { companyIds: ids }).slice(0, 2),
    compare: () => (main.length ? [{ type: 'compare', over: about.length > 1 ? 'latest' : 'span', metricKeys: main.slice(0, BOARD_LIMITS.compareMetrics) }] : []),
    statements: () => first.map((c) => ({ type: 'statements', companyId: c.id, statement: 'income' })), moneyFlow: () => first.map((c) => ({ type: 'moneyFlow', companyId: c.id })), redFlags: () => [{ type: 'redFlags' }],
    quotes: () => (passages.length ? [{ type: 'quotes', passages: passages.slice(0, BOARD_LIMITS.passages) }] : []), note: () => [],
  };
  if (!about.some((c) => held.get(c.id)?.size) && !passages.length) return [];
  // How a lender is doing shows in its bad loans, and not in its sales.
  const loans = sections.includes('chart') && about.length > 0 && about.every((c) => c.entityType === 'BANK' || c.entityType === 'NBFC') && !start.blocks.some((b) => b.type === 'chart' && b.metricKeys.includes('gross_npa')) ? chartsFor(['gross_npa', 'net_npa'].filter(holds), about, { companyIds: ids }).slice(0, 1) : [];
  const blocks = [...loans, ...sections.filter((s) => !start.blocks.some((b) => b.type === s) && !(s === 'chart' && loans.length)).flatMap((s) => make[s]())];
  return keepValid(start, [...(ids.length > start.companyIds.length ? [{ op: 'setCompanies' as const, companyIds: ids }] : []), ...blocks.map((block): BoardOperation => ({ op: 'addBlock', block }))], known);
}

/** "Which companies have ROCE above 20%" is a list to look up, not a company to read about. */
function screenBlock(question: string): BlockContent[] {
  if (!/\b(?:compan(?:y|ies)|stocks?|shares|firms?|banks|screen|which|find)\b/i.test(question)) return [];
  const { query, notUnderstood } = parseScreenByRules(question);
  if (!query.filters.length || notUnderstood.length) return [];
  const { country, sectors, filters, sort } = query;
  return [{ type: 'screen', limit: 10, view: 'list', query: { country, sectors, filters, ...(sort ? { sort } : {}) } }];
}
