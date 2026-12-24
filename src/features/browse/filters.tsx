import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { hrefFor, type View } from './view';

const Choice = ({ href, on, children }: { href: string; on: boolean; children: string }) => (
  <Link href={href} aria-current={on || undefined} className={cn('inline-flex min-h-11 items-center border-b-2 border-transparent text-ink-soft hover:text-ink sm:min-h-9', on && 'border-pen font-semibold text-ink')}>{children}</Link>
);

export function SearchAndFilters({ view }: { view: View }) {
  const to = (change: Partial<View>) => hrefFor({ ...view, page: 1, ...change });
  return (
    <>
      <form role="search" action="/companies" className="flex max-w-2xl gap-2">
        {view.market ? <input type="hidden" name="market" value={view.market} /> : null}
        {view.banks ? <input type="hidden" name="kind" value="banks" /> : null}
        <label htmlFor="q" className="sr-only">Company name or symbol</label>
        <Input id="q" name="q" type="search" defaultValue={view.q} placeholder="Company name or symbol" autoComplete="off" enterKeyHint="search" className="h-12 text-lg" />
        <Button type="submit" size="lg" className="h-12 shrink-0">Search</Button>
      </form>
      <nav aria-label="Filter companies" className="mt-3 flex flex-wrap items-center gap-x-5 border-b border-rule">
        <Choice href={to({ market: null })} on={view.market === null}>All markets</Choice>
        <Choice href={to({ market: 'IN' })} on={view.market === 'IN'}>India</Choice>
        <Choice href={to({ market: 'US' })} on={view.market === 'US'}>United States</Choice>
        <span aria-hidden className="h-5 w-px bg-rule-strong max-sm:hidden" />
        <Choice href={to({ banks: !view.banks })} on={view.banks}>{view.banks ? 'Banks only (remove)' : 'Banks only'}</Choice>
        {view.q ? null : <Link href={to({ withData: !view.withData })} className="inline-flex min-h-11 items-center text-pen underline underline-offset-4 sm:ml-auto sm:min-h-9">{view.withData ? 'Show every listed company' : 'Only companies with figures'}</Link>}
      </nav>
    </>
  );
}
