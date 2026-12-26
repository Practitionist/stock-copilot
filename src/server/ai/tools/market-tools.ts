import { namesInQuestion } from '../evidence/names.ts';
import { mayNameAnother } from '../evidence/unlisted.ts';
import { z } from 'zod';
import type { FigureRef, InstrumentRef, MetricPoint } from '../../../contracts/index.ts';
import { isMetricKey, METRIC_BY_KEY, METRICS } from '../../../contracts/metrics.ts';
import { BOARD_LIMITS } from '../../../contracts/board.ts';
import { screenQuerySchema } from '../../../contracts/screener.ts';
import type { Fact, FactUnit } from '../validation/factsheet.ts';
import { rankingLines } from '../validation/ranking.ts';
import { extractNumbers, normaliseText } from '../validation/grounding.ts';
import { fundingOf } from '../evidence/lender-debt.ts';
import { safeLabel } from '../evidence/untrusted.ts';
import { reportsBehind, reportSource } from '../../reports/source.ts';
import { defineTool, instrumentOrThrow, ToolInputError, type ToolContext } from './registry.ts';

const instrumentId = z.string().min(1).max(40).describe('Instrument id such as "NSE:TCS", from resolveCompany');
const metricKey = z.string().refine(isMetricKey, 'Unknown metric key');
export const METRIC_GUIDE = METRICS.map((m) => `${m.key} (${m.label})`).join(', ');
const describe = (i: InstrumentRef) => `${i.id} | ${safeLabel(i.name, 80)} | ${i.entityType} | ${i.country} | ${i.sector ?? 'sector unknown'} | ${i.coverage ? 'has reported numbers' : 'no reported numbers yet'}`;

/** Whether the lowest figure is the good end, and so comes first. */
export const lowerFirst = (key: string) => METRIC_BY_KEY.get(key)?.higherIsBetter === false;
/** Newest first, whatever order the store returns. */
export const newestFirst = (points: readonly MetricPoint[]) => [...points].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));

export async function addMetrics(ctx: Pick<ToolContext, 'deps' | 'ledger'>, instrument: InstrumentRef, keys: string[], periodType: 'ANNUAL' | 'QUARTER', periods: number) {
  const points = await ctx.deps.market.getMetrics(instrument.id, keys, { periodType, limit: periods });
  const facts = keys.flatMap((key) => newestFirst(points.filter((p) => p.key === key && p.periodType === periodType)).slice(0, periods).flatMap((p) => ctx.ledger.addMetric(instrument, p) ?? []));
  const missing = keys.filter((key) => !points.some((p) => p.key === key));
  return { facts, missing };
}

const resolveCompany = defineTool({
  name: 'resolveCompany', scope: 'public', timeoutMs: 5000, maxChars: 2000,
  description: 'Find a listed company by name or symbol. Returns instrument ids.',
  inputSchema: z.object({ query: z.string().min(1).max(80), country: z.enum(['IN', 'US']).optional() }),
  async execute({ query, country }, ctx) {
    // "HDFC Life" finds HDFC Bank, which is another company.
    const { unlisted } = mayNameAnother(query) ? await namesInQuestion(query, ctx.deps.market) : { unlisted: [] };
    if (unlisted.length) return `No company called ${unlisted.map((n) => `"${n}"`).join(' or ')} is in our list. Say that we do not have it. A company with a similar name is another company.`;
    const hits = await ctx.deps.market.searchInstruments(query, { country, limit: 5 });
    hits.forEach((h) => ctx.ledger.addCompany(h));
    return hits.length ? hits.map(describe).join('\n') : 'No listed company matches that name.';
  },
});

const getFacts = defineTool({
  name: 'getFacts', scope: 'public', timeoutMs: 8000, maxChars: 9000,
  description: `Reported and calculated numbers for one company, each with a citable id. Metric keys: ${METRIC_GUIDE}.`,
  inputSchema: z.object({ instrumentId, metricKeys: z.array(metricKey).min(1).max(12), periodType: z.enum(['ANNUAL', 'QUARTER']).default('ANNUAL'), periods: z.number().int().min(1).max(8).default(3) }),
  async execute(input, ctx) {
    const instrument = await instrumentOrThrow(ctx, input.instrumentId);
    ctx.onProgress('reading', `Reading ${safeLabel(instrument.name, 60)}’s reported numbers`);
    const { facts, missing } = await addMetrics(ctx, instrument, input.metricKeys, input.periodType, input.periods);
    return [...facts.map(ctx.ledger.factLine), ...missing.map((k) => `${METRIC_BY_KEY.get(k)?.label ?? k}: not available for this company.`)].join('\n') || 'No numbers are available for this company.';
  },
});

const getFunding = defineTool({
  name: 'getFunding', scope: 'public', timeoutMs: 8000, maxChars: 3000,
  description: 'What a bank or finance company has lent out and what it owes: total loans, borrowings, customer deposits (banks) and equity to assets, for the last years. Use it for any question about the debt, deposits or size of the loan book of a lender. Other companies: getFacts with debt_to_equity.',
  inputSchema: z.object({ instrumentId, periods: z.number().int().min(1).max(5).default(3) }),
  async execute(input, ctx) {
    const instrument = await instrumentOrThrow(ctx, input.instrumentId);
    if (instrument.entityType !== 'BANK' && instrument.entityType !== 'NBFC') return 'This is only for banks and finance companies. Use getFacts with debt_to_equity.';
    ctx.onProgress('reading', `Reading what ${safeLabel(instrument.name, 60)} owes`);
    const rows = await fundingOf(instrument, input.periods, ctx, { loans: true });
    const missing = rows.filter((r) => !r.facts.length).map((r) => `${r.what}: not available for this company.`);
    return [...rows.flatMap((r) => r.facts.map(ctx.ledger.factLine)), ...missing, 'Deposits are customers’ money, not debt. Never call them debt or add them to borrowings.'].join('\n');
  },
});

const FORENSIC_KEYS = ['beneish_m', 'piotroski_f', 'altman_z', 'accruals_ratio', 'ocf_to_net_income', 'ocf_to_ebitda', 'promoter_pledge'];
const getForensics = defineTool({
  name: 'getForensics', scope: 'public', timeoutMs: 8000, maxChars: 7000,
  description: 'Accounting-quality scores and red flags found by code for one company. Lenders do not get Beneish or Altman.',
  inputSchema: z.object({ instrumentId }),
  async execute(input, ctx) {
    const instrument = await instrumentOrThrow(ctx, input.instrumentId);
    ctx.onProgress('reading', 'Checking accounting red flags');
    const [{ facts }, flags] = await Promise.all([addMetrics(ctx, instrument, FORENSIC_KEYS, 'ANNUAL', 3), ctx.deps.market.getRedFlags(instrument.id)]);
    const extra = await addMetrics(ctx, instrument, [...new Set(flags.flatMap((f) => f.metricKeys))].filter(isMetricKey).slice(0, 12), 'ANNUAL', 2);
    const lines = [...new Set([...facts, ...extra.facts])].map(ctx.ledger.factLine);
    // The flag text explains the numbers. It has no id, so the model must cite the facts themselves.
    return [...lines, flags.length ? 'RED FLAGS (cite the facts above, not this list):' : 'No red flags were raised by the checks that could run.', ...flags.map((f) => `- ${f.severity}: ${f.title}. Uses: ${f.metricKeys.join(', ')}`)].join('\n');
  },
});

const compare = defineTool({
  name: 'compare', scope: 'public', timeoutMs: 10_000, maxChars: 9000,
  description: 'The latest yearly value of the same metrics for 2 to 10 companies.',
  inputSchema: z.object({ instrumentIds: z.array(instrumentId).min(2).max(BOARD_LIMITS.companies), metricKeys: z.array(metricKey).min(1).max(8) }),
  async execute(input, ctx) {
    ctx.onProgress('reading', 'Comparing reported numbers');
    const rows = await Promise.all(input.instrumentIds.map((id) => instrumentOrThrow(ctx, id)));
    const results: string[] = [];
    for (const instrument of rows) { // in order, so citation ids are stable for the same request
      const { facts, missing } = await addMetrics(ctx, instrument, input.metricKeys, 'ANNUAL', 1);
      results.push(...facts.map(ctx.ledger.factLine), ...missing.map((k) => `${safeLabel(instrument.name, 60)}: ${METRIC_BY_KEY.get(k)?.label ?? k} is not available.`));
    }
    const places = rankingLines([...ctx.ledger.facts.values()].filter((f) => rows.some((r) => r.id === f.company?.id) && input.metricKeys.includes(f.metricKeys?.[0] ?? '')), lowerFirst, (f) => f.company!.name);
    return [...results, ...(places.length ? ['PLACES (copy a place from here, never work one out):', ...places] : [])].join('\n');
  },
});

const runScreen = defineTool({
  name: 'runScreen', scope: 'public', timeoutMs: 10_000, maxChars: 8000,
  description: `Find companies that meet number filters. Percent metrics use 20 for 20%. Metric keys: ${METRIC_GUIDE}.`,
  inputSchema: screenQuerySchema.omit({ page: true, pageSize: true }),
  async execute(input, ctx) {
    ctx.onProgress('reading', 'Running the screen');
    const { rows, total, missingData } = await ctx.deps.market.runScreen(screenQuerySchema.parse({ ...input, page: 1, pageSize: 10 }));
    if (!rows.length) return 'No company with reported numbers meets these filters.';
    const count = ctx.ledger.addFact({
      dedupe: `screen:${JSON.stringify(input)}`, label: 'Companies that meet the filters', value: total, unit: 'count', formulaVersion: null,
      provenance: { source: 'computed:screen', sourceUrl: null, asOf: new Date().toISOString(), licence: 'PUBLIC' },
    });
    const keys = [...new Set([...input.filters.map((f) => f.metricKey), ...(input.sort ? [input.sort.metricKey] : [])])].slice(0, 6);
    const lines = [ctx.ledger.factLine(count)];
    for (const { instrument } of rows) {
      lines.push(describe(instrument));
      // Read back through getMetrics so every number carries its own source and date.
      const { facts } = await addMetrics(ctx, instrument, keys, 'ANNUAL', 1);
      lines.push(...facts.map((f) => `  ${ctx.ledger.factLine(f)}`));
    }
    if (missingData > 0) lines.push('Some companies were left out because they have not reported one of these numbers, or report it in another currency. Say so in gaps.');
    return lines.join('\n');
  },
});

const UNIT_ALIASES: Record<string, FactUnit> = { percent: 'percent', '%': 'percent', ratio: 'ratio', x: 'ratio', currency: 'currency', INR: 'currency', USD: 'currency', score: 'score', count: 'count', days: 'count', shares: 'count', years: 'count', fraction: 'fraction', 'percentage points': 'points' };
/** The result is an amount in another currency, which a fact cannot label yet. */
const NOT_OFFERED = new Set(['convert_currency']);
/** Mixing a percentage with an amount in these would give a number that means nothing. */
const SAME_UNIT = new Set(['growth_pct', 'cagr_pct', 'percentage_share', 'percentage_point_change', 'ratio', 'difference', 'sum', 'average', 'cash_cycle_days']);
const YEAR_MS = 365.25 * 86_400_000;
const argument = z.union([z.object({ factId: z.string().regex(/^f\d+$/) }), z.object({ userValue: z.number().finite() }), z.object({ yearsBetween: z.tuple([z.string(), z.string()]) })]);

/** What is worked out from a figure of the person's own report is as private as the figure, and goes when the report goes. */
function calculatedFrom(used: readonly Fact[], formulaVersion: string, asOf: string) {
  const reports = used.flatMap((f) => reportsBehind(f.source));
  return { source: reports.length ? reportSource(reports) : `computed:${formulaVersion}`, sourceUrl: null, asOf, licence: reports.length ? 'USER' as const : 'PUBLIC' as const };
}

const calculate = defineTool({
  name: 'calculate', scope: 'public', timeoutMs: 3000, maxChars: 2000,
  description: 'Run a named formula. Each argument is {"factId":"f3"} for a fact you already have, {"userValue":12} for a number the user wrote in the question, or {"yearsBetween":["f1","f4"]} for the years between two facts. Call with name "list" to see the formulas.',
  inputSchema: z.object({ name: z.string().min(1).max(60), args: z.record(z.string().max(40), argument).default({}) }),
  async execute({ name, args }, ctx) {
    const calculations = ctx.deps.finance.calculations.filter((c) => !NOT_OFFERED.has(c.name));
    const spec = calculations.find((c) => c.name === name);
    if (!spec) return calculations.length ? calculations.map((c) => `${c.name}(${c.args.join(', ')}): ${c.description}`).join('\n') : 'No formulas are available.';
    ctx.onProgress('calculating', 'Calculating');
    // Numbers may only come from evidence or from the user, otherwise an invented input would become a citable fact.
    const fromUser = extractNumbers(normaliseText(ctx.question)).flatMap((n) => [n.value, Math.abs(n.value)]);
    const values: Record<string, number> = {};
    const parts: string[] = [];
    let currency: 'INR' | 'USD' | undefined;
    let asOf = '';
    const units = new Set<FactUnit>();
    const used: NonNullable<ReturnType<typeof ctx.ledger.facts.get>>[] = [];
    const inputs: { basis: readonly FigureRef[] }[] = [];
    for (const key of spec.args) {
      const arg = args[key];
      if (!arg) throw new ToolInputError(`"${key}" is missing.`);
      if ('factId' in arg) {
        const fact = ctx.ledger.facts.get(arg.factId);
        if (!fact) throw new ToolInputError(`There is no fact ${arg.factId}.`);
        if (fact.value === null) throw new ToolInputError(`${fact.label} is not available, so this cannot be calculated.`);
        if (fact.currency && currency && fact.currency !== currency) throw new ToolInputError('These facts are in different currencies.');
        currency ??= fact.currency;
        if (!asOf || fact.asOf < asOf) asOf = fact.asOf;
        units.add(fact.unit);
        used.push(fact);
        inputs.push(fact);
        values[key] = fact.value;
        parts.push(`${key} from ${fact.id}`);
      } else if ('yearsBetween' in arg) {
        const ends = arg.yearsBetween.map((id) => Date.parse(ctx.ledger.facts.get(id)?.periodEnd ?? ''));
        const years = Math.round(Math.abs(ends[0] - ends[1]) / YEAR_MS);
        if (!Number.isFinite(years) || years < 1) throw new ToolInputError('These two facts are not at least a year apart.');
        values[key] = years;
        parts.push(`${key} from ${arg.yearsBetween.join(' and ')}`);
      } else {
        if (!fromUser.some((v) => Math.abs(v - arg.userValue) < 1e-9)) throw new ToolInputError(`${arg.userValue} was not in the user's question. Use a fact instead.`);
        values[key] = arg.userValue;
        parts.push(`${key} as the user assumed`);
      }
    }
    if (SAME_UNIT.has(name) && units.size > 1) throw new ToolInputError('These facts are in different units.');
    const result = ctx.deps.finance.calculate(name, values);
    if (!result || !Number.isFinite(result.value)) return 'This cannot be calculated from the available numbers.';
    const unit = result.unit === 'same as inputs' ? [...units][0] : UNIT_ALIASES[result.unit];
    if (!unit) return 'This formula returned a unit we cannot show.';
    const fact = ctx.ledger.addFact({
      // By what it was worked out from: two companies can have the same figures and not the same history.
      dedupe: `calc:${name}:${JSON.stringify(spec.args.map((key) => args[key]))}`, label: `${result.label} (calculated: ${parts.join(', ')})`, value: result.value, unit,
      currency: unit === 'currency' ? currency : undefined, formulaVersion: result.formulaVersion,
      // Only when every input can be looked up again: a sum with one unknown part cannot be checked.
      ...(inputs.every((f) => f.basis.length) ? { basis: inputs.flatMap((f) => f.basis) } : {}),
      caution: ctx.ledger.cautionsFor(used.map((f) => f.id)).join(' ') || null, uses: used.flatMap((f) => f.uses),
      about: { derived: true, metricKeys: [...new Set(used.flatMap((f) => f.metricKeys ?? []))], company: new Set(used.map((f) => f.company?.id)).size === 1 ? used[0].company : undefined },
      provenance: calculatedFrom(used, result.formulaVersion, asOf || new Date().toISOString()),
    });
    return ctx.ledger.factLine(fact);
  },
});

export const marketTools = [resolveCompany, getFacts, getFunding, getForensics, compare, runScreen, calculate];
