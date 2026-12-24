import type { Metadata } from 'next';
import { DataGapNote, EmptyState } from '@/components/data/notes';
import { PageHeader } from '@/components/shell/page-header';
import { LinkButton } from '@/components/ui/button';
import { Comparison } from '@/features/compare/comparison';
import { ComparePicker } from '@/features/compare/picker';
import { buildGroups, differences } from '@/features/compare/rows';
import { idsFromParam } from '@/features/compare/url';
import { requireUser } from '@/server/auth/session';
import { marketService } from '@/server/market';

export const metadata: Metadata = { title: 'Compare companies' };

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ ids?: string | string[] }> }) {
  await requireUser();
  const ids = idsFromParam((await searchParams).ids);
  const companies = (await Promise.all(ids.map((id) => marketService.getCompany(id)))).filter((c) => c !== null);
  const names = companies.map((c) => c.instrument.name);
  const question = `Compare ${names.join(', ')}: what differs in growth, profitability, cash and debt?`;
  return (
    <>
      <PageHeader title="Compare companies" description="Up to five companies side by side, from their latest annual accounts. This lays out the figures; it does not say which is better."
        actions={companies.length >= 2 ? <LinkButton href={`/ask?q=${encodeURIComponent(question)}&${companies.map((c) => `company=${encodeURIComponent(c.instrument.id)}`).join('&')}`}>Ask about this comparison</LinkButton> : null} />
      <ComparePicker chosen={companies.map((c) => c.instrument)} />
      <div className="mt-6 flex flex-col gap-4">
        {companies.length === 0 ? (
          <EmptyState title="Add two or more companies">Search by name or symbol above. Banks can be compared too: measures that do not apply to them say so.</EmptyState>
        ) : (
          <>
            {differences(companies).map((d) => <p key={d} className="border-l-2 border-warn pl-3 text-sm">{d}</p>)}
            <Comparison companies={companies} groups={buildGroups(companies)} />
            <DataGapNote gaps={companies.flatMap((c) => c.dataGaps.map((g) => `${c.instrument.name}: ${g}`))} />
          </>
        )}
      </div>
    </>
  );
}
