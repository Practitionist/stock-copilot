import { BOARD_LIMITS, type Board, type BlockContent, type BoardCompany } from '../../contracts/board.ts';
import { METRIC_BY_KEY, METRICS, type MetricDefinition } from '../../contracts/metrics.ts';
import { ASSUMPTION_BY_KEY, assumptionsFor, scenarioModel } from '../../contracts/scenario.ts';
import { currencyName } from '../format.ts';

export type Companies = ReadonlyMap<string, BoardCompany>;
export const EMPTY_SPAN = { periodType: 'ANNUAL', count: 8 } as const;
export const newBoard = (title: string, companyIds: readonly string[] = []): Board => ({ title, companyIds: [...companyIds], span: { ...EMPTY_SPAN }, blocks: [], nextBlock: 1 });

const KINDS = { GENERAL: 'this kind of company', BANK: 'a bank', NBFC: 'a lender', INSURER: 'an insurer' } as const;
export const list = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
/** Lower-cases an ordinary first word but leaves ROCE and P/E alone. */
export const lower = (label: string): string => (/^[A-Z][a-z]/.test(label) && !/^(?:Beneish|Piotroski|Altman)\b/.test(label) ? label[0].toLowerCase() + label.slice(1) : label);
/** The name a board has until someone gives it another. */
export const autoTitle = (ids: readonly string[], companies: ReadonlyMap<string, BoardCompany>): string => { const names = list(ids.map((id) => companies.get(id)?.short ?? id)); return names.length > BOARD_LIMITS.title ? `${ids.length} companies` : names; };
export const labelOf = (key: string): string => METRIC_BY_KEY.get(key)?.label ?? key;
/** People who compare banks say NPA. The plain words stand beside it. */
const BANKERS: Readonly<Record<string, readonly [wide: string, short: string]>> = { gross_npa: ['Gross NPA (bad loans)', 'gross NPA'], net_npa: ['Net NPA (after provisions)', 'net NPA'], nim: ['Net interest margin (NIM)', 'NIM'], casa: ['CASA ratio', 'CASA'], capital_adequacy: ['Capital adequacy', 'capital adequacy'] };
export const wideLabel = (key: string): string => BANKERS[key]?.[0] ?? labelOf(key);
export const briefLabel = (key: string): string => BANKERS[key]?.[1] ?? lower(labelOf(key));
export const metricNames = (keys: readonly string[]): string => list(keys.map((k) => lower(labelOf(k))));
export const applies = (d: MetricDefinition, c: BoardCompany): boolean => d.appliesTo.includes(c.entityType);

/** The companies of a block: its own, or the whole board's. */
export function companiesOf(block: BlockContent, board: Pick<Board, 'companyIds'>): string[] {
  if (block.type === 'screen' || block.type === 'quotes' || block.type === 'note') return [];
  if ('companyId' in block) return [block.companyId];
  return block.companyIds ? board.companyIds.filter((id) => block.companyIds!.includes(id)) : board.companyIds;
}

const isAmount = (key: string) => METRIC_BY_KEY.get(key)?.unit === 'currency';
/** Rupees and dollars on one axis would make one company look eighty times the other. Unknown currencies have nothing to draw yet. */
function currencyClash(names: BoardCompany[]): string | null {
  const known = names.filter((c) => c.accountsCurrency !== null);
  const [first] = known;
  const other = known.find((c) => c.accountsCurrency !== first.accountsCurrency);
  return other ? `${first.short} reports in ${currencyName(first.accountsCurrency!)} and ${other.short} in ${currencyName(other.accountsCurrency!)}` : null;
}

/** Why a chart cannot be drawn for these companies. Null when it can. */
export function chartProblem(block: Extract<BlockContent, { type: 'chart' }>, companies: BoardCompany[]): string | null {
  const metrics = block.metricKeys.flatMap((k) => METRIC_BY_KEY.get(k) ?? []);
  for (const d of metrics) {
    const out = companies.filter((c) => !applies(d, c));
    if (out.length) return `${d.label} is not a meaningful measure for ${KINDS[out[0].entityType]}, so ${list(out.map((c) => c.short))} cannot be on this chart. ${suggestFor(out[0])}`;
  }
  if (block.kind === 'rank' && (metrics.length !== 1 || companies.length < 2)) return 'Companies in order need exactly one measure and at least two companies.';
  if (block.until !== undefined && block.since === undefined && block.kind !== 'rank') return 'Only companies in order can be shown for one year by itself.';
  if (block.since !== undefined) {
    if (block.kind !== 'rank' || (block.until !== undefined && block.until <= block.since)) return 'A change needs companies in order, a year to count from, and a later year to count to.';
    if (metrics.some((d) => d.unit !== 'percent')) return 'Only a measure in per cent can be compared by how far it moved. Use a chart over the years.';
  }
  if (block.kind === 'combo') {
    if (metrics.length !== 2 || companies.length !== 1) return 'A chart of bars with a line needs exactly two measures and one company.';
  } else if (new Set(metrics.map((d) => d.unit)).size > 1) return `${list(metrics.map((d) => d.label))} are in different units, so they cannot share one axis. Use a separate chart for each, or bars with a line for one company.`;
  if (metrics.length > 1 && metrics.length * companies.length > BOARD_LIMITS.chartSeries) return `That is ${metrics.length * companies.length} lines on one chart. The most that can be read is ${BOARD_LIMITS.chartSeries}. Use fewer measures or companies, or a table.`;
  const clash = metrics.some((d) => d.unit === 'currency') ? currencyClash(companies) : null;
  return clash && `${clash}, so amounts cannot share one axis. Use a growth or margin measure, a table, or one chart for each company.`;
}
const suggestFor = (c: BoardCompany) => (c.entityType === 'GENERAL' ? '' : `Measures that fit: ${METRICS.filter((d) => applies(d, c) && (d.group === 'lender' || d.key === 'roe' || d.key === 'net_income')).slice(0, 5).map((d) => d.key).join(', ')}.`).trim();

function scenarioProblem(block: Extract<BlockContent, { type: 'scenario' }>, c: BoardCompany): string | null {
  const model = scenarioModel(c.entityType);
  if (!model) return 'What-if scenarios are not supported for insurers yet.';
  if (!c.coverage) return `We do not have the accounts of ${c.short} yet, so a what-if has nothing to start from.`;
  const fits = assumptionsFor(model);
  const wrong = Object.entries(block.assumptions).filter(([, v]) => v !== undefined).map(([k]) => k).find((k) => !fits.some((d) => d.key === k));
  return wrong ? `${ASSUMPTION_BY_KEY.get(wrong)?.label ?? wrong} is not used for ${KINDS[c.entityType]}. ${c.short} has: ${list(fits.map((d) => lower(d.label)))}.` : null;
}

/** Why a block cannot be on the board, in words a reader understands and the model can act on. */
export function blockProblem(block: BlockContent, board: Board, companies: Companies): string | null {
  if ('metricKeys' in block) {
    const unknown = block.metricKeys.find((k) => !METRIC_BY_KEY.has(k));
    if (unknown) return `There is no measure called "${unknown}". We show only measures we can calculate.`;
  }
  const named = 'companyId' in block ? [block.companyId] : 'companyIds' in block ? block.companyIds ?? [] : [];
  const stranger = named.find((id) => !board.companyIds.includes(id));
  if (stranger) return companies.has(stranger) ? `${companies.get(stranger)!.short} is not on the board. Add it to the board's companies first.` : `We do not know a company with the id "${stranger}".`;
  if (block.type === 'screen') {
    const amounts = [...block.query.filters.filter((f) => f.value !== 0).map((f) => f.metricKey), ...(block.query.sort ? [block.query.sort.metricKey] : [])].filter(isAmount);
    return block.query.country === 'ALL' && amounts.length ? 'Rupee and dollar amounts cannot be compared. Choose India or the US to filter or sort by an amount.' : null;
  }
  if (block.type === 'quotes' || block.type === 'note') return null;
  const mine = companiesOf(block, board).flatMap((id) => companies.get(id) ?? []);
  if (!mine.length) return 'There is no company on the board yet. Add one first.';
  if (block.type === 'chart') return chartProblem(block, mine);
  if (block.type === 'scenario') return scenarioProblem(block, mine[0]);
  if ('metricKeys' in block) {
    const wrong = block.metricKeys.map((k) => METRIC_BY_KEY.get(k)!).find((d) => !mine.some((c) => applies(d, c)));
    if (wrong) return `${wrong.label} is not a meaningful measure for ${KINDS[mine[0].entityType]}, so there is nothing to show for ${list(mine.map((c) => c.short))}. ${suggestFor(mine[0])}`.trim();
  }
  return null;
}
