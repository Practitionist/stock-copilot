import 'server-only';
import type { ReactNode } from 'react';
import { companyHistory } from '@/features/home/history';
import { ReasonChart } from '@/features/home/reason-chart';
import { reasonFigures } from '@/features/home/figures';
import type { listNotifications, thesisReasons } from './queries';

/**
 * A chart for each message about a reason that is a number. The newest message about a reason gets it, and a message
 * whose reason has since been rewritten gets none, so a chart is never shown beside words it does not belong to.
 */
export async function reasonCharts(listed: ReturnType<typeof listNotifications>, held: PromiseLike<Awaited<ReturnType<typeof thesisReasons>>>): Promise<Record<string, ReactNode>> {
  const [{ rows }, theses] = await Promise.all([listed, held]);
  const seen = new Set<string>();
  const about = rows.flatMap((n) => {
    const thesis = n.type === 'THESIS_CHANGED' ? theses.find((t) => n.href === `/theses/${t.id}`) : undefined;
    const claim = thesis?.claims.find((c) => n.body === `You wrote: ${c.text}`);
    const key = `${thesis?.id} ${claim?.text}`;
    if (!thesis || claim?.kind !== 'METRIC' || !claim.metricKey || seen.has(key)) return [];
    seen.add(key);
    return [{ id: n.id, thesis, claim: { ...claim, kind: 'METRIC' as const } }];
  });
  if (about.length === 0) return {};
  const history = await companyHistory(about.map((a) => a.thesis.instrumentId), about.map((a) => a.claim.metricKey!));
  return Object.fromEntries(about.flatMap(({ id, thesis, claim }) => {
    const company = history.get(thesis.instrumentId);
    return company && reasonFigures(claim, company.metrics) ? [[id, <ReasonChart key={id} company={company.instrument.name} claim={claim} metrics={company.metrics} />]] : [];
  }));
}
