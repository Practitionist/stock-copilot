import { z } from 'zod';
import type { Provenance } from './common.ts';
import type { EntityKind, MetricUnit } from './metrics.ts';

/**
 * A what-if: the person's own assumptions put through plain arithmetic, beside the same arithmetic with nothing changed.
 * It is not a forecast, and it has no share price in it. Percentages are written as 12.5 for 12.5%.
 */
export const SCENARIO_YEARS = { min: 1, max: 5, usual: 3 } as const;
export const SCENARIO_NOTE = 'Your assumptions, not a forecast.';

export type ScenarioModel = 'company' | 'lender';
/** Which arithmetic fits a company. Null: not supported yet. */
export const scenarioModel = (entityType: EntityKind): ScenarioModel | null => (entityType === 'GENERAL' ? 'company' : entityType === 'INSURER' ? null : 'lender');
interface AssumptionDefinition { key: string; model: ScenarioModel | 'both'; label: string; plain: string; min: number; max: number; /** Shown first. The others sit under "More assumptions". */ main: boolean }
const a = <K extends string>(key: K, model: AssumptionDefinition['model'], label: string, plain: string, min: number, max: number, main = true) => ({ key, model, label, plain, min, max, main });

/** Every number a scenario rests on. The limits stop typing mistakes. They say nothing about what is likely. */
export const ASSUMPTIONS = [
  a('revenueGrowth', 'company', 'Revenue growth a year', 'How much more, or less, it sells each year', -50, 100),
  a('operatingMargin', 'company', 'Operating margin', 'Operating profit as a share of revenue', -100, 90),
  a('taxRate', 'both', 'Tax rate', 'Tax as a share of profit before tax', 0, 60),
  a('capex', 'company', 'Capital spending', 'Spent on buildings, equipment and software, as a share of revenue', 0, 100),
  a('workingCapital', 'company', 'Working capital', 'Money tied up in unpaid customer bills and stock, as a share of revenue', 0, 150),
  a('otherIncome', 'company', 'Interest and other income', 'What it earns or pays outside its business, such as interest, as a share of revenue', -50, 50, false),
  a('depreciation', 'company', 'Depreciation', 'The yearly wear of buildings and equipment, as a share of revenue. It lowers profit but no cash leaves', 0, 60, false),
  a('loanGrowth', 'lender', 'Loan growth a year', 'How much more, or less, it lends each year', -50, 100),
  a('marginOnLoans', 'lender', 'Margin on loans', 'Net interest margin: interest earned less interest paid, as a share of its average loans. Banks report a lower margin, because they count other assets too', 0, 40),
  a('creditCost', 'lender', 'Credit cost', 'Set aside for bad loans in a year, as a share of its average loans', 0, 25),
  a('costToIncome', 'lender', 'Cost to income', 'Running costs as a share of income', 0, 150),
  a('feeIncome', 'lender', 'Fees and other income', 'Income other than interest, as a share of net interest income', 0, 300, false),
] as const satisfies readonly AssumptionDefinition[];
export type AssumptionKey = (typeof ASSUMPTIONS)[number]['key'];
export const ASSUMPTION_BY_KEY = new Map<string, (typeof ASSUMPTIONS)[number]>(ASSUMPTIONS.map((d) => [d.key, d]));
/** In the order of the screen: the main ones first, tax after what comes before it in the accounts. */
export const assumptionsFor = (model: ScenarioModel) => {
  const own = ASSUMPTIONS.filter((d) => d.model === model || d.model === 'both');
  const before = (d: (typeof own)[number]) => (!d.main ? 2 : model === 'lender' && d.key === 'taxRate' ? 1 : 0);
  return own.toSorted((x, y) => before(x) - before(y));
};

/** Only what the person changed. Whatever is left out stays as in "Carry on as now". */
export const assumptionsSchema = z.strictObject(Object.fromEntries(ASSUMPTIONS.map((d) => [d.key, z.number().min(d.min).max(d.max).optional()])) as Record<AssumptionKey, z.ZodOptional<z.ZodNumber>>);
export type Assumptions = z.infer<typeof assumptionsSchema>;
export const scenarioFields = { years: z.number().int().min(SCENARIO_YEARS.min).max(SCENARIO_YEARS.max), assumptions: assumptionsSchema };

/** REPORTED: from the last full year of accounts alone. WORKED_OUT: from several years. YOURS: typed by the person. */
export type AssumptionOrigin = 'REPORTED' | 'WORKED_OUT' | 'YOURS';
export interface ScenarioAssumption {
  key: AssumptionKey; label: string; plain: string; min: number; max: number; main: boolean;
  /** "Carry on as now". Null always comes with a reason, and the person can still type a figure. */
  now: { value: number | null; origin: Exclude<AssumptionOrigin, 'YOURS'>; /** Where it comes from, in words. */ how: string; reason: string | null; /** Growth since a merger or a change of definition, not over three years: what it is measured from, in words. Say it on screen. */ since?: string };
  /** What the second case uses: the person's figure, or `now`. */
  used: { value: number | null; origin: AssumptionOrigin };
}
export interface ScenarioMeasure {
  key: 'revenue' | 'operatingProfit' | 'netProfit' | 'freeCashFlow' | 'operatingMargin' | 'netMargin'; label: string; plain: string; unit: MetricUnit;
  /** One value for each reported period, then one for each year ahead. A null has its reason in `why`. */
  reported: (number | null)[]; now: (number | null)[]; yours: (number | null)[];
  why: { reported: string | null; now: string | null; yours: string | null };
}
export interface ScenarioResult {
  model: ScenarioModel; formulaVersion: string; currency: string;
  /** Last days of the reported years, oldest first, then of the years ahead. */
  reportedEnds: string[]; aheadEnds: string[];
  assumptions: ScenarioAssumption[]; measures: ScenarioMeasure[];
  /** What a careful reader should know about the arithmetic. */
  notes: string[];
}
export interface ScenarioData extends ScenarioResult { currency: 'INR' | 'USD'; source: Provenance }
