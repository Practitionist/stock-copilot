import 'server-only';
import { list } from '@/lib/board/rules';
import { formatPeriod } from '@/lib/format';
import { db } from '@/server/db';
import { visibleLicences } from '@/server/policy';

/** A yearly report that has been filed, and the last year of accounts we hold. */
export interface Unread { filed: string; held: string }
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Companies that have filed a newer annual report than the accounts we hold, in one trip. The company page says the same of one company. */
export async function newerFiled(ids: readonly string[]): Promise<Map<string, Unread>> {
  if (!ids.length) return new Map();
  const mine = { instrumentId: { in: [...new Set(ids)] }, licence: { in: visibleLicences() } };
  const [filed, held] = await Promise.all([
    db.filing.groupBy({ by: ['instrumentId'], where: { ...mine, type: 'ANNUAL_REPORT', ownerUserId: null, periodEnd: { not: null } }, _max: { periodEnd: true } }),
    db.statementPeriod.groupBy({ by: ['instrumentId'], where: { ...mine, periodType: 'ANNUAL', supersededById: null }, _max: { periodEnd: true } }),
  ]);
  return new Map(filed.flatMap((f): [string, Unread][] => {
    const last = held.find((h) => h.instrumentId === f.instrumentId)?._max.periodEnd, end = f._max.periodEnd;
    return f.instrumentId && last && end && end > last ? [[f.instrumentId, { filed: day(end), held: day(last) }]] : [];
  }));
}
/** Said wherever figures of those older accounts are shown, once for all companies it is equally true of. */
export function newerNotes(ids: readonly string[], unread: ReadonlyMap<string, Unread>, nameOf: (id: string) => string): string[] {
  return [...Map.groupBy(ids.filter((id) => unread.has(id)), (id) => `${unread.get(id)!.filed} ${unread.get(id)!.held}`).values()].map((same) => {
    const { filed, held } = unread.get(same[0]!)!, one = same.length === 1;
    return `${list(same.map(nameOf))} ${one ? 'has filed its annual report' : 'have filed their annual reports'} for the year to ${formatPeriod(filed)}. The accounts in ${one ? 'it' : 'them'} are not in the data we read yet, so figures from ${one ? 'its' : 'their'} accounts end in ${formatPeriod(held)}.`;
  });
}
