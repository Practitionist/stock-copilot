import { z } from 'zod';
import { thesisInputSchema } from '../../../contracts/thesis.ts';
import type { Provenance } from '../../../contracts/common.ts';
import { companyOf } from '../evidence/ledger.ts';
import { safeLabel } from '../evidence/untrusted.ts';
import { findAdvisoryLanguage } from '../validation/grounding.ts';
import { defineTool, instrumentOrThrow, ToolInputError, type ToolContext } from './registry.ts';

const own = (asOf = new Date().toISOString()): Provenance => ({ source: 'your saved work', sourceUrl: null, asOf, licence: 'USER' });

const getThesis = defineTool({
  name: 'getThesis', scope: 'user', timeoutMs: 5000, maxChars: 6000,
  description: 'The theses this user saved, with the latest check of each reason. Optional: only for one company.',
  inputSchema: z.object({ instrumentId: z.string().max(40).optional() }),
  async execute({ instrumentId }, ctx) {
    ctx.onProgress('reading', 'Reading your saved theses');
    const rows = await ctx.deps.workspace.getTheses(ctx.userId, instrumentId);
    if (!rows.length) return 'The user has no saved thesis here.';
    // Shown as context. The user's own words are not evidence, so they get no id.
    return rows.map((t) => `${safeLabel(t.instrument.name, 60)} (${t.instrument.id}): "${safeLabel(t.title)}", status ${t.status}\n${t.claims.map((c) => `  - ${safeLabel(c.text, 300)}: ${c.status}`).join('\n')}`).join('\n');
  },
});

/** Weights by market value in one currency. Any missing price or rate means no weights at all, not a partial guess. */
export async function portfolioWeights(ctx: Pick<ToolContext, 'deps' | 'userId'>) {
  const holdings = await ctx.deps.workspace.getHoldings(ctx.userId);
  const merged = new Map<string, (typeof holdings)[number]>();
  for (const h of holdings) { const m = merged.get(h.instrument.id); merged.set(h.instrument.id, m ? { ...m, quantity: m.quantity + h.quantity } : h); }
  const rows = [...merged.values()];
  const needsFx = new Set(rows.map((r) => r.instrument.currency)).size > 1;
  const [quotes, fx] = await Promise.all([Promise.all(rows.map((r) => ctx.deps.market.getQuote(r.instrument.id))), needsFx ? ctx.deps.market.getFxRate('USDINR') : null]);
  const values = rows.map((r, i) => {
    const q = quotes[i];
    if (!q || (needsFx && r.instrument.currency === 'USD' && !fx)) return null;
    return r.quantity * q.price * (needsFx && r.instrument.currency === 'USD' ? fx!.rate : 1);
  });
  const total = values.reduce<number | null>((t, v) => (t === null || v === null ? null : t + v), 0);
  const dates = quotes.flatMap((q) => (q ? [q.provenance.asOf] : [])).sort();
  return rows.map((r, i) => ({ instrument: r.instrument, weightPct: total && values[i] !== null ? (values[i]! / total) * 100 : null, asOf: dates[0] ?? new Date().toISOString() }));
}

const getPortfolio = defineTool({
  name: 'getPortfolio', scope: 'user', timeoutMs: 8000, maxChars: 6000,
  description: 'The companies this user holds and each one’s share of the portfolio. No quantities or amounts. In the answer write "your holdings".',
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    ctx.onProgress('reading', 'Reading your portfolio');
    const rows = await portfolioWeights(ctx);
    if (!rows.length) return 'The user has no saved holdings.';
    return rows.sort((a, b) => (b.weightPct ?? 0) - (a.weightPct ?? 0)).slice(0, 40).map((r) => `${r.instrument.id} | ${ctx.ledger.factLine(ctx.ledger.addFact({
      dedupe: `weight:${r.instrument.id}`, label: `${safeLabel(r.instrument.name, 60)}: share of your holdings by value`, value: r.weightPct === null ? null : Math.round(r.weightPct * 10) / 10, unit: 'percent',
      formulaVersion: 'portfolio-weight@1', provenance: own(r.asOf), reason: 'A price or exchange rate is missing', about: { company: companyOf(r.instrument) },
    }))}`).join('\n');
  },
});

const draftThesis = defineTool({
  name: 'draftThesis', scope: 'user', timeoutMs: 5000, maxChars: 1000,
  description: 'Prepare a thesis from reasons the user stated in the question. It is shown for the user to confirm and is not saved.',
  inputSchema: thesisInputSchema,
  async execute(input, ctx) {
    await instrumentOrThrow(ctx, input.instrumentId);
    if ([input.title, input.summary, ...input.claims.map((c) => c.text)].some((t) => findAdvisoryLanguage(t).length > 0)) throw new ToolInputError('A thesis states reasons, not advice. Reword it.');
    ctx.draft.thesis = input;
    return 'Draft prepared. Tell the user they can review it before anything is saved.';
  },
});

/** getPortfolio exists only when the user ticked "include my portfolio" for this question. */
export const workspaceTools = (includePortfolio: boolean) => [getThesis, draftThesis, ...(includePortfolio ? [getPortfolio] : [])];
