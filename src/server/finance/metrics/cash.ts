import type { LineItem } from '../../../contracts/metrics.ts';
import { freeCashFlow, ocfToEbitda } from '../core/ratios.ts';
import { type Calc, type FormulaGroup } from './calc.ts';

const daysOf = (c: Calc, balance: LineItem, flow: LineItem): number =>
  (365 * c.average(balance)) / c.positive(c.year(flow), flow);

export const cash: FormulaGroup = {
  ocf: { version: 'ocf@1', formula: 'Reported cash from operations for the period', requires: ['operatingCashFlow'], compute: (c) => c.own('operatingCashFlow') },
  fcf: {
    version: 'fcf@1', formula: 'cash from operations - capital expenditure', requires: ['operatingCashFlow', 'capex'],
    compute: (c) => freeCashFlow({ periodEnd: '', operatingCashFlow: c.own('operatingCashFlow'), capex: c.own('capex') }) ?? NaN,
  },
  ocf_to_ebitda: {
    version: 'ocf-ebitda@1', formula: 'cash from operations / EBITDA', requires: ['operatingCashFlow', 'ebitda'],
    compute: (c) => {
      const p = c.statement(['operatingCashFlow', 'ebitda']);
      c.positive(p.ebitda ?? NaN, 'ebitda');
      return 100 * (ocfToEbitda(p) ?? NaN);
    },
  },
  ocf_to_net_income: {
    version: 'ocf-profit@1', formula: 'cash from operations / net profit', requires: ['operatingCashFlow', 'netIncome'],
    compute: (c) => c.year('operatingCashFlow') / c.positive(c.year('netIncome'), 'netIncome'),
  },
  receivable_days: { version: 'days-avg@1', formula: '365 x average receivables / revenue', requires: ['receivables', 'revenue'], compute: (c) => daysOf(c, 'receivables', 'revenue') },
  inventory_days: { version: 'days-avg@1', formula: '365 x average inventory / cost of revenue', requires: ['inventory', 'costOfRevenue'], compute: (c) => daysOf(c, 'inventory', 'costOfRevenue') },
};
