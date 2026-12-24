import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { textLink } from '@/components/ui/styles';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { formatDate, formatNumber } from '@/lib/format';
import { searchCustomers } from '@/server/admin';
import { requireUser } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Customers' };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireUser(['business_admin']);
  const { q = '', page: rawPage } = await searchParams;
  const page = Math.max(1, Math.trunc(Number(rawPage)) || 1);
  const { rows, total } = await searchCustomers(q, page);
  return (
    <>
      <PageHeader title="Customers" description="Email addresses are partly hidden. Holdings, theses and questions are not shown to staff." />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <Field label="Name, email or id" className="min-w-0 flex-[1_1_14rem] sm:max-w-md"><Input name="q" type="search" defaultValue={q} /></Field>
        <Button type="submit">Search</Button>
      </form>
      <p className="tabular mb-2 text-sm text-ink-soft">{formatNumber(total, 0)} {total === 1 ? 'account' : 'accounts'}</p>
      <Table stack caption="Customers" hideCaption>
        <THead><Tr><Th>Name</Th><Th>Email</Th><Th>Plan</Th><Th>Role</Th><Th>Joined</Th><Th numeric>AI runs, 30 days</Th></Tr></THead>
        <TBody>
          {rows.map((r) => (
            <Tr key={r.id}>
              <Th scope="row" className="font-normal"><Link href={`/admin/customers/${r.id}`} className={textLink}>{r.name}</Link></Th>
              <Td label="Email">{r.email}</Td><Td label="Plan">{r.plan}</Td><Td label="Role">{r.role.replace('_', ' ')}</Td><Td label="Joined">{formatDate(r.joinedAt)}</Td><Td numeric label="AI runs, 30 days">{r.runs30d}</Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      <Pagination className="mt-4" page={page} pageCount={Math.ceil(total / 25)} hrefFor={(p) => `/admin/customers?q=${encodeURIComponent(q)}&page=${p}`} />
    </>
  );
}
