import type { BlockContent, Board, BoardOperation } from '../../contracts/board.ts';
import { ASSUMPTIONS } from '../../contracts/scenario.ts';
import { formatNumber } from '../format.ts';
import { companiesOf, list, lower, metricNames, wideLabel, type Companies } from './rules.ts';

const STATEMENT = { income: 'profit and loss', balance: 'balance sheet', cash: 'cash flow' } as const;
/** "operating margin 18%, 3 years ahead", or that nothing was changed. */
export function assumptionText({ assumptions, years }: Pick<Extract<BlockContent, { type: 'scenario' }>, 'assumptions' | 'years'>): string {
  const own = ASSUMPTIONS.flatMap((d) => { const v = assumptions[d.key]; return v === undefined ? [] : [`${lower(d.label)} ${formatNumber(v)}%`]; });
  return `${own.length ? list(own) : 'nothing changed yet'}, ${years} ${years === 1 ? 'year' : 'years'} ahead`;
}
export const spanText = ({ periodType, count }: Board['span']): string => `the last ${count} ${periodType === 'ANNUAL' ? 'years' : 'quarters'}`;

const sinceText = ({ since, until }: { since?: number; until?: number }) => (until === undefined ? `since ${since}` : `from ${since} to ${until}`);
/** What a block shows, to follow "Added" or "Removed": "a chart of operating margin". */
export function blockText(block: BlockContent, companies: Companies): string {
  const of = (id: string) => companies.get(id)?.short ?? id;
  switch (block.type) {
    case 'tiles': return `headline figures: ${metricNames(block.metricKeys)}`;
    case 'chart': return block.since !== undefined ? `how far ${metricNames(block.metricKeys)} moved at each company, ${sinceText(block)}` : block.kind === 'rank' ? `${metricNames(block.metricKeys)} of each company in order${block.until === undefined ? '' : `, ${block.until}`}` : `a chart of ${metricNames(block.metricKeys)}`;
    case 'compare': return `a table of ${metricNames(block.metricKeys)}`;
    case 'statements': return `the ${STATEMENT[block.statement]} of ${of(block.companyId)}`;
    case 'screen': return 'a list of companies that meet your conditions';
    case 'moneyFlow': return `where the money went at ${of(block.companyId)}`;
    case 'redFlags': return 'the accounting checks';
    case 'quotes': return 'quotes from the filings';
    case 'note': return 'a note';
    case 'price': return `the share price chart of ${of(block.companyId)}`;
    case 'scenario': return `a what-if for ${of(block.companyId)} with ${assumptionText(block)}`;
  }
}

/** So many names would fill the heading and say nothing that the chart does not. */
const many = (block: BlockContent, board: Pick<Board, 'companyIds'>) => companiesOf(block, board).length > 4;
/** A heading written by code, for a block without its own. */
export function headingOf(block: BlockContent, board: Pick<Board, 'companyIds'>, companies: Companies, /** The year it shows, in words. Known once the figures are. */ period?: string): string {
  if (block.title) return block.title;
  const names = list(companiesOf(block, board).map((id) => companies.get(id)?.short ?? id));
  const start = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  switch (block.type) {
    case 'tiles': return `${names}: key figures`;
    case 'chart': case 'compare': if (many(block, board)) return block.type === 'chart' ? `${list(block.metricKeys.map(wideLabel))}: ${block.since !== undefined ? `change ${sinceText(block)}` : block.kind === 'rank' ? period ?? block.until ?? 'latest year' : 'over time'}` : `${block.metricKeys.length < 4 ? list(block.metricKeys.map(wideLabel)) : `All ${companiesOf(block, board).length} side by side`}: ${block.type === 'compare' && block.over === 'span' ? 'every period' : period ?? 'latest year'}`; return block.metricKeys.length > 4 ? `${names}, side by side` : `${start(metricNames(block.metricKeys))}: ${names}${block.type === 'chart' && block.kind === 'rank' && block.since === undefined && (period ?? block.until) ? `, ${period ?? block.until}` : ''}`;
    case 'statements': return `${start(STATEMENT[block.statement])}: ${names}`;
    case 'screen': return 'Companies that meet your conditions';
    case 'moneyFlow': return `Where the money went: ${names}`;
    case 'redFlags': return `Accounting checks: ${names}`;
    case 'quotes': return 'From the filings';
    case 'note': return block.by === 'PERSON' ? 'Your note' : 'What stands out';
    case 'price': return `Share price: ${names}`;
    case 'scenario': return `What if: ${names}`;
  }
}

/** One plain line for each change, for the chat and for the undo button. */
export function describeChanges(before: Board, operations: readonly BoardOperation[], companies: Companies): string[] {
  const blocks = new Map(before.blocks.map((b) => [b.id, b as BlockContent]));
  let ids = before.companyIds;
  return operations.flatMap((op): string[] => {
    const was = 'blockId' in op && op.blockId ? blocks.get(op.blockId) : undefined;
    switch (op.op) {
      case 'setTitle': return [`Named the board "${op.title}"`];
      case 'setSpan': return [`Set the board to ${spanText(op.span)}`];
      case 'setCompanies': {
        const name = (id: string) => companies.get(id)?.short ?? id;
        const [added, gone] = [op.companyIds.filter((id) => !ids.includes(id)), ids.filter((id) => !op.companyIds.includes(id))];
        ids = op.companyIds;
        return [...(added.length ? [`Added ${list(added.map(name))}`] : []), ...(gone.length ? [`Removed ${list(gone.map(name))}`] : []), ...(!added.length && !gone.length ? ['Changed the order of the companies'] : [])];
      }
      case 'addBlock': if (op.blockId) blocks.set(op.blockId, op.block); return [`Added ${blockText(op.block, companies)}`];
      case 'updateBlock': blocks.set(op.blockId, op.block); return [was && was.type !== op.block.type ? `Changed ${blockText(was, companies)} to ${blockText(op.block, companies)}` : `Changed ${blockText(op.block, companies)}`];
      case 'moveBlock': return [`Moved ${was ? blockText(was, companies) : 'a block'}`];
      case 'removeBlock': return [`Removed ${was ? blockText(was, companies) : 'a block'}`];
    }
  });
}
