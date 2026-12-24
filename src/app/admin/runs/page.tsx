import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { textLink } from '@/components/ui/styles';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { formatMicroUsd } from '@/features/admin/money';
import { formatDateTime, formatNumber } from '@/lib/format';
import { RunKind, RunStatus } from '@/generated/prisma/enums';
import { listRuns } from '@/server/admin';
import { requireUser } from '@/server/auth/session';

export const metadata: Metadata = { title: 'AI runs' };
const words = (s: string) => s.toLowerCase().replace(/_/g, ' ');
const options = (values: Record<string, string>) => Object.values(values).map((v) => ({ value: v, label: words(v) }));

export default async function RunsPage({ searchParams }: { searchParams: Promise<{ kind?: string; status?: string; page?: string }> }) {
  await requireUser(['staff_engineer']);
  const { kind = '', status = '', page: rawPage } = await searchParams;
  const page = Math.max(1, Math.trunc(Number(rawPage)) || 1);
  const { runs, total } = await listRuns(new URLSearchParams({ kind, status }), page);
  return (
    <>
      <PageHeader title="AI runs" description="Timing, size and cost. What people asked and were told is not shown." />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <Field label="Kind"><Select name="kind" defaultValue={kind} placeholder="All kinds" options={options(RunKind)} /></Field>
        <Field label="Status"><Select name="status" defaultValue={status} placeholder="All statuses" options={options(RunStatus)} /></Field>
        <Button type="submit">Filter</Button>
      </form>
      <p className="tabular mb-2 text-sm text-ink-soft">{formatNumber(total, 0)} {total === 1 ? 'run' : 'runs'}</p>
      {total === 0 ? <p>No runs to show.</p> : (
        <Table stack caption="AI runs" hideCaption>
          <THead><Tr><Th>Started</Th><Th>Kind</Th><Th>Status</Th><Th numeric>Seconds</Th><Th numeric>Tokens in / out</Th><Th numeric>Cost</Th></Tr></THead>
          <TBody>
            {runs.map((r) => (
              <Tr key={r.id}>
                <Th scope="row" className="font-normal"><Link href={`/admin/runs/${r.id}`} className={textLink}>{formatDateTime(r.createdAt)}</Link></Th>
                <Td label="Kind">{words(r.kind)}</Td><Td label="Status">{words(r.status)}</Td>
                <Td numeric label="Seconds">{r.latencyMs === null ? 'Not finished' : formatNumber(r.latencyMs / 1000, 1)}</Td>
                <Td numeric label="Tokens in / out">{formatNumber(r.inputTokens, 0)} / {formatNumber(r.outputTokens, 0)}</Td>
                <Td numeric label="Cost">{formatMicroUsd(r.costMicroUsd)}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination className="mt-4" page={page} pageCount={Math.ceil(total / 50)} hrefFor={(p) => `/admin/runs?${new URLSearchParams({ kind, status, page: String(p) }).toString()}`} />
    </>
  );
}
