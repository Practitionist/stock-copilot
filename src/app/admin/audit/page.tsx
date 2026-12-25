import type { Metadata } from 'next';
import { PageHeader } from '@/components/shell/page-header';
import { Pagination } from '@/components/ui/pagination';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { formatDateTime, formatNumber } from '@/lib/format';
import { listAudit } from '@/server/admin';
import { requireUser } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Change log' };
const PAGE = 50;

/** "quickPerMonth: 200 to 250" for a change, the plain value for anything else. */
function describe(meta: unknown): string {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return '';
  const show = (v: unknown) => (v === null ? 'none' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  return Object.entries(meta).map(([key, v]) => (v && typeof v === 'object' && 'from' in v && 'to' in v ? `${key}: ${show(v.from)} to ${show(v.to)}` : `${key}: ${show(v)}`)).join(', ');
}

/** On screen a lens is called a guide. */
const plain = (code: string) => code.replace(/^lens\b/, 'guide');

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireUser(['business_admin', 'staff_engineer']);
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number((await searchParams).page)) || 1));
  const { rows, total } = await listAudit(page, PAGE);
  return (
    <>
      <PageHeader title="Change log" description="Every change made from the admin screens, with who made it and why. Entries cannot be edited." />
      <p className="tabular mb-2 text-sm text-ink-soft">{formatNumber(total, 0)} {total === 1 ? 'change' : 'changes'}</p>
      {rows.length === 0 ? <p>No changes to show.</p> : (
        <Table stack caption="Changes, newest first" hideCaption>
          <THead><Tr><Th>When</Th><Th>What</Th><Th>On</Th><Th>Details</Th><Th>Reason</Th><Th>Made by</Th></Tr></THead>
          <TBody>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Th scope="row" className="font-normal whitespace-nowrap">{formatDateTime(r.createdAt)}</Th>
                <Td label="What">{plain(r.action)}</Td><Td label="On" className="break-all">{r.target ? plain(r.target) : 'Not recorded'}</Td>
                <Td label="Details" className="break-words">{describe(r.meta) || 'None'}</Td><Td label="Reason" className="break-words">{r.reason ?? 'Not given'}</Td>
                <Td label="Made by" className="break-all">{r.actorId ?? 'The system'}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination className="mt-4" page={page} pageCount={Math.ceil(total / PAGE)} hrefFor={(p) => `/admin/audit?page=${p}`} />
    </>
  );
}
