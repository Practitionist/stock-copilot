import { editBoard } from './board-tool.ts';
import { filingTools } from './filing-tools.ts';
import { marketTools } from './market-tools.ts';
import { bindTools, type ToolContext, type ToolDefinition } from './registry.ts';
import { workspaceTools } from './workspace-tools.ts';

export const toolsFor = (ctx: ToolContext): ToolDefinition[] => [...marketTools, ...filingTools, ...workspaceTools(ctx.includePortfolio)];
const boardTools = (ctx: ToolContext) => (ctx.board ? [editBoard] : []);
export const quickTools = (ctx: ToolContext) => bindTools([...toolsFor(ctx), ...boardTools(ctx)], ctx);
/** The writer of a memo has its evidence already. It only lays it out. */
export const writerTools = (ctx: ToolContext) => bindTools(boardTools(ctx), ctx);
/** Memo workers run in parallel and have no reason to touch the user's saved work beyond holdings. */
export const workerTools = (ctx: ToolContext) => bindTools(toolsFor(ctx).filter((t) => t.name !== 'draftThesis' && t.name !== 'getThesis'), ctx);
export type { ToolContext } from './registry.ts';
