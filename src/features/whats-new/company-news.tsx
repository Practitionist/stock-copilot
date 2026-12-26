import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { externalUrl } from '@/components/data/safe-url';
import { textLink } from '@/components/ui/styles';
import { companyHref } from '@/features/settings/links';
import { shortName } from '@/features/company/name';
import { sourceLabel } from '@/lib/source-label';
import type { CompanyNews, NewsItem, Source } from '@/server/whats-new';

const OPEN: Record<NewsItem['kind'], string> = { year: 'See every measure', filed: 'Open the company page', unread: 'Open the company page', check: 'Read about this check', reason: 'Open what you wrote', said: 'Open your document' };

function From({ source, about }: { source: Source | null | undefined; about: string }) {
  const url = externalUrl(source?.url), from = sourceLabel(source?.name);
  if (!from) return null;
  return url ? <a href={url} target="_blank" rel="noreferrer" className={`inline-flex min-h-11 items-center gap-1 sm:min-h-7 ${textLink}`}>{from}<span className="sr-only"> for {about}, in a new tab</span><ExternalLink aria-hidden className="size-3.5" /></a> : <span>{from}</span>;
}

function Item({ item, name }: { item: NewsItem; name: string }) {
  return (
    <li className="border-t border-rule py-3">
      <h3 className="font-sans text-base font-semibold tracking-normal break-words">{item.title}</h3>
      {item.moves?.length ? (
        <ul className="mt-1 space-y-1">
          {item.moves.map((m) => <li key={m.key}><span className="font-semibold">{m.label}</span> <span className="text-sm text-ink-soft">({m.plain.charAt(0).toLowerCase() + m.plain.slice(1)})</span>: <span className="tabular">{m.text}</span>{m.source ? <span className="block text-[13px] text-ink-soft"><From source={m.source} about={`${m.label}, ${name}`} /></span> : null}</li>)}
        </ul>
      ) : null}
      {item.text ? <p className="mt-1 max-w-prose break-words text-ink-soft">{item.text}</p> : null}
      <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px] text-ink-soft">
        {item.when ? <span>{item.when}</span> : null}
        <From source={item.source} about={name} />
        {item.href ? <Link href={item.href} prefetch={false} className={`inline-flex min-h-11 items-center sm:min-h-7 ${textLink}`}>{OPEN[item.kind]}<span className="sr-only">: {name}</span></Link> : null}
      </p>
    </li>
  );
}

export function CompanyNewsSection({ news, joined }: { news: CompanyNews; /** It came onto the list after the visit before. */ joined: boolean }) {
  const { instrument, items } = news, name = shortName(instrument);
  return (
    <section aria-labelledby={`new-${instrument.id}`} className="border-t border-rule-strong py-6">
      <h2 id={`new-${instrument.id}`} className="text-xl"><Link href={companyHref(instrument)} prefetch={false} className={textLink}>{name}</Link></h2>
      {joined ? <p className="mt-1 text-sm text-ink-soft">New on your list, so this is its newest year against the one before.</p> : null}
      <ul className="mt-3">{items.map((item, i) => <Item key={i} item={item} name={name} />)}</ul>
    </section>
  );
}
