import 'server-only';
import { start } from 'workflow/api';
import { sendDigests } from './digest';
import { extractGuidanceBacklog } from './follow-up';
import { runJob, type Counts, type JobOutcome } from './job-run';
import { embedPending, monthlyGrants, purgeExpired, rankIndia, refreshFx, refreshInstruments, sweepStuckRuns } from './jobs';
import { refreshCoverageWorkflow } from './workflows';

export { ingestCompany, type CompanyIngestSummary } from './ingest-company';

/** Short jobs finish inside the request. */
const SHORT: Record<string, () => Promise<Counts>> = { refreshInstruments, rankIndia, embedPending, sweepStuckRuns, monthlyGrants, purgeExpired, refreshFx, extractGuidance: () => extractGuidanceBacklog(), digest: () => sendDigests() };
const COMPANIES_PER_RUN = 40;

export const JOB_NAMES = [...Object.keys(SHORT), 'refreshCoverage'] as const;
export type JobResult = JobOutcome | { status: 'STARTED'; workflowRunId: string };

/** Used by the cron route and by the admin "run now" button. Null means there is no such job. */
export async function triggerJob(name: string): Promise<JobResult | null> {
  if (name === 'refreshCoverage') return { status: 'STARTED', workflowRunId: (await start(refreshCoverageWorkflow, [COMPANIES_PER_RUN])).runId };
  if (!Object.hasOwn(SHORT, name)) return null;
  return runJob(name, SHORT[name]);
}
