import type { LineItem } from '../../contracts/metrics.ts';
import type { ReadReport } from '../../contracts/report.ts';
import { accountsOf } from './figures.ts';

/** How much of a report whose figures are known was read right. For tests and for measuring real reports by hand. */
export interface Accuracy { right: number; wrong: string[]; missing: string[]; total: number }
export function measure(read: ReadReport, truth: Partial<Record<string, Record<string, Partial<Record<LineItem, number | null>>>>>): Accuracy {
  const out: Accuracy = { right: 0, wrong: [], missing: [], total: 0 };
  const accounts = accountsOf(read);
  for (const [basis, years] of Object.entries(truth)) for (const [end, items] of Object.entries(years ?? {})) for (const [item, expected] of Object.entries(items)) {
    const got = accounts.find((a) => a.basis === basis)?.items.get(end)?.[item as LineItem], name = `${basis} ${end} ${item}`;
    out.total += 1;
    if (got === undefined || got === null) out.missing.push(name);
    else if (Math.abs(got - expected!) <= Math.abs(expected!) * 1e-9) out.right += 1;
    else out.wrong.push(`${name}: read ${got}, printed ${expected}`);
  }
  return out;
}
