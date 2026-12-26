import { FilePlus } from 'lucide-react';
import { LinkButton } from '@/components/ui/button';
import { list } from '@/lib/board/rules';
import { cn } from '@/lib/utils';

/** Where a report is added for one company. `from` is the conversation to come back to. */
export const addReportHref = (companyId: string, from: string | null): string => `/documents?company=${encodeURIComponent(companyId)}${from ? `&from=${encodeURIComponent(from)}` : ''}`;
/** Back to the conversation, with its last question in the box. */
export const backToQuestion = (from: string): string => `/ask/${encodeURIComponent(from)}?again=1`;
export const conversationId = (value: unknown): string | null => (typeof value === 'string' && /^[\w-]{8,64}$/.test(value) ? value : null);

/** For names that are no company of our list. Any company's report can be asked about. */
export function AddUnlisted({ names, from, uploads }: { names: readonly string[]; from: string | null; uploads: boolean }) {
  if (!names.length || !uploads) return null;
  return (
    <div className="rounded-lg border border-rule bg-surface p-4 text-sm">
      <p>Have {names.length > 1 ? 'their reports' : `the report of ${names[0]}`}? Paste its link or upload the PDF, and ask about it. Only you see it.</p>
      <div className="mt-3"><LinkButton href={`/documents${from ? `?from=${encodeURIComponent(from)}` : ''}`} variant="secondary" size="sm"><FilePlus aria-hidden className="size-4" />Add a report</LinkButton></div>
    </div>
  );
}
/** For companies we hold no accounts of: what is missing, and the way to add it. */
export function AddReport({ companies, from, uploads, className }: { companies: readonly { id: string; name: string }[]; from: string | null; /** Documents can be uploaded on this site. */ uploads: boolean; className?: string }) {
  if (!companies.length) return null;
  const several = companies.length > 1;
  return (
    <div className={cn('rounded-lg border border-rule bg-surface p-4 text-sm', className)}>
      <p><span className="font-semibold">We hold no accounts of {list(companies.map((c) => c.name))}.</span> {uploads ? `Add ${several ? 'their annual reports' : 'its annual report'}, check the figures we read from it, and your charts use them. Only you see them.` : 'Reports cannot be added on this site yet.'}</p>
      {uploads ? <div className="mt-3 flex flex-wrap gap-2">{companies.map((c) => <LinkButton key={c.id} href={addReportHref(c.id, from)} variant="secondary" size="sm"><FilePlus aria-hidden className="size-4" />{several ? `Add the report of ${c.name}` : 'Add its annual report'}</LinkButton>)}</div> : null}
    </div>
  );
}
