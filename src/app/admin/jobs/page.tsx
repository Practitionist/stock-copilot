import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { Badge } from '@/components/ui/badge';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { HealthList } from '@/features/admin/health-list';
import { jobHistory } from '@/features/admin/jobs';
import { Section } from '@/features/settings/parts';
import { formatDateTime } from '@/lib/format';
import { getSystemHealth } from '@/server/admin';
import { requireUser } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Jobs' };

export default async function JobsPage() {
  await requireUser(['staff_engineer']);
  const [runs, health] = await Promise.all([jobHistory(), getSystemHealth()]);
  return (
    <>
      <PageHeader title="Jobs" description="Scheduled work and how fresh the data is." />
      <Section title="Data freshness"><HealthList items={health.data} /></Section>
      <Section title="Recent job runs">
        {runs.length === 0 ? <p className="text-ink-soft">No job has run in this environment yet.</p> : (
          <Table stack caption="Job runs, newest first" hideCaption>
            <THead><Tr><Th>Job</Th><Th>Started</Th><Th>Status</Th><Th numeric>Seconds</Th><Th>Counts</Th></Tr></THead>
            <TBody>
              {runs.map((r) => (
                <Tr key={r.id}>
                  <Th scope="row" className="font-normal">{r.name}{r.error ? <span className="block text-[13px] break-words text-down">{r.error}</span> : null}</Th>
                  <Td label="Started">{formatDateTime(r.startedAt)}</Td>
                  <Td label="Status"><Badge tone={r.status === 'FAILED' ? 'down' : r.status === 'SUCCEEDED' ? 'up' : 'neutral'}>{r.status.toLowerCase()}</Badge></Td>
                  <Td numeric label="Seconds">{r.seconds ?? 'Running'}</Td>
                  <Td label="Counts">{r.counts || 'None'}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
    </>
  );
}
