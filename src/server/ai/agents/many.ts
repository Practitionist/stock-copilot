import { shortName } from '../../../features/company/name.ts';
import { measured, type Shown } from '../../boards/stated.ts';
import { METRIC_BY_KEY } from '../../../contracts/metrics.ts';
import type { EvidenceLedger } from '../evidence/ledger.ts';
import { inAskedOrder, overviewMetrics, topicMetrics } from '../evidence/topics.ts';
import { addMetrics, lowerFirst } from '../tools/market-tools.ts';
import { rankingLines } from '../validation/ranking.ts';
import type { CopilotSession } from './session.ts';

/** Years of the company asked about, so that its own change can be told. */
const OWN_YEARS = 3;
/** The measures a question about many companies is about. Amounts only say who is big, so they are left out unless asked for by name. */
export function measuresForMany(question: string, entityType: Parameters<typeof overviewMetrics>[0]): string[] {
  const { asked } = topicMetrics(question, entityType);
  return (asked.length ? inAskedOrder(question, asked) : overviewMetrics(entityType).filter((k) => METRIC_BY_KEY.get(k)?.unit !== 'currency')).slice(0, 4);
}

/** Fetches what the question needs and puts every measure in order, so the model has nothing to look up and no place to work out. */
export async function gatherMany(session: CopilotSession): Promise<string> {
  const { companies, focus } = session.input.many!, { ledger } = session, on = { deps: session.deps, ledger };
  const keys = [...new Set(companies.flatMap((c) => measuresForMany(session.input.question, c.entityType)))].slice(0, 5);
  // Asked for together, added in order, so that the ids are the same each time.
  await Promise.all(companies.map((c) => session.deps.market.getMetrics(c.id, keys, { periodType: 'ANNUAL', limit: 1 })));
  for (const c of companies) await addMetrics(on, c, keys, 'ANNUAL', c.id === focus?.id ? OWN_YEARS : 1);
  const facts = [...ledger.facts.values()], known = new Map(companies.map((c) => [c.id, shortName(c)]));
  return [
    focus ? `The question is about ${shortName(focus)}, compared with the others.` : 'The question is about all of them alike.',
    `FACTS (id | what | value | date)\n${facts.map(ledger.factLine).join('\n')}`,
    `PLACES\n${rankingLines(facts, lowerFirst, (f) => known.get(f.company!.id) ?? f.company!.name).join('\n') || 'none'}`,
  ].join('\n\n');
}

/** How the net interest margin is measured differs between banks and between reports, so it is said beside every answer that uses one. */
export function marginNotes(cited: readonly string[], ledger: EvidenceLedger): string[] {
  const used = [...new Set(cited)].flatMap((id) => ledger.facts.get(id) ?? []).filter((f) => f.stated && f.metricKeys?.[0] === 'nim' && f.company);
  const newest = [...Map.groupBy(used, (f) => f.company!.id).values()].map((fs) => fs.reduce((a, b) => ((b.periodEnd ?? '') > (a.periodEnd ?? '') ? b : a)));
  if (!newest.length) return [];
  return measured(newest.map((f): Shown => ({ key: 'nim', label: METRIC_BY_KEY.get('nim')!.label, name: shortName(f.company!), points: [{ key: 'nim', periodType: 'ANNUAL', periodEnd: f.periodEnd!, value: f.value, currency: null, status: 'OK', reason: null, formulaVersion: '', provenance: null, stated: f.stated! }] })));
}
