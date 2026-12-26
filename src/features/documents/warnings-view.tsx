import Link from 'next/link';
import { LinkButton } from '@/components/ui/button';
import { textLink } from '@/components/ui/styles';
import { unitNote, WARNING_PLACES, WARNING_TEXT, type WarningItem, type WarningQuote, type WarningsView } from '@/contracts';
import { FlagCard } from '@/features/company/red-flags';
import { formatPeriod } from '@/lib/format';
import { pageHref } from './opening-view';

type Report = WarningsView['document'];
const yearOf = (d: Report) => (d.periodEnd ? `the report for the year to ${formatPeriod(d.periodEnd)}` : 'the report before');
function Page({ of, page, children }: { of: Report; page: number; children?: string }) {
  return <a href={pageHref(of, page)} target="_blank" rel="noreferrer" className={textLink}>{children ?? `page ${page}`}<span className="sr-only"> of {of.title}, in a new tab</span></a>;
}
/** The words of the report, whose they are, and the page. Dots show where a long sentence was cut. */
function Words({ q, of }: { q: WarningQuote; of: Report }) {
  const unit = unitNote(q);
  return (
    <figure className="mt-3">
      <blockquote className="border-l-2 border-rule-strong pl-3 break-words">{/^[\p{Ll},;)]/u.test(q.quote) ? '… ' : ''}{q.quote}{/[.!?:;)”"\d]$/.test(q.quote) ? '' : ' …'}</blockquote>
      <figcaption className="mt-1 pl-3 text-[13px] text-ink-faint">{WARNING_PLACES[q.place]}, <Page of={of} page={q.page} />{q.table && q.table !== q.page ? <>. The table is on <Page of={of} page={q.table} /></> : q.table ? '. The table is on that page' : ''}.{unit ? <strong className="block font-semibold text-ink-soft">{unit.replace(/^./, (c) => c.toUpperCase())}.</strong> : null}</figcaption>
    </figure>
  );
}
function Before({ item: { state, before }, previous }: { item: WarningItem; previous: Report | null }) {
  if (!before || !previous || state === 'USUAL') return null;
  const at = before.quote ? <> (<Page of={previous} page={before.quote.page} />)</> : null, report = yearOf(previous);
  const text = state === 'FOUND' ? { FOUND: <>Also in {report}{at}.</>, NONE: <>{before.isNew ? 'New. ' : ''}{report.charAt(0).toUpperCase() + report.slice(1)} denied it{at}.</>, LOOK: <>In {report} we found only words near it{at}.</>, NOT_FOUND: <>We did not find it in {report}.</>, USUAL: null }[before.state]
    : before.state === 'FOUND' ? <>It was in {report}{at}.</> : null;
  return text ? <p className="mt-3 text-sm font-semibold">{text}</p> : null;
}

/** What an annual report itself says about things people look at twice. Four states that are never mixed: found, words near it, denied by the report, and not found by us. */
export function WarningsPage({ view }: { view: WarningsView }) {
  const { document: d, previous, items, figures } = view, of = (s: WarningItem['state']) => items.filter((i) => i.state === s), [found, look, none, unknown, usual] = [of('FOUND'), of('LOOK'), of('NONE'), of('NOT_FOUND'), of('USUAL')];
  return (
    <div className="max-w-3xl space-y-12">
      <p className="text-ink-soft">Fixed rules read the report and copy its own words. No AI takes part. This is a reading list and not a verdict: most of these have ordinary reasons, and we give no score.{previous ? ` Beside it: ${yearOf(previous)}.` : ''}</p>
      {view.audited ? null : <p className="rounded-lg bg-sunken px-4 py-3">We could not find an auditor’s report in this document, so what an auditor would say is missing here.</p>}
      <section aria-labelledby="found">
        <h2 id="found" className="text-xl">{found.length ? `Look at these twice (${found.length})` : 'We found nothing to look at twice'}</h2>
        <ul className="mt-2 divide-y divide-rule border-b border-rule">
          {found.map((i) => (
            <li key={i.id} id={`item-${i.id}`} className="scroll-mt-20 py-5">
              <h3 className="text-lg">{WARNING_TEXT[i.id].title}</h3>
              <p className="mt-1 text-sm text-ink-soft">{WARNING_TEXT[i.id].why}</p>
              {i.quotes.map((q, n) => <Words key={n} q={q} of={d} />)}
              {i.see.length ? <p className="mt-3">{i.quotes.length ? 'See also' : 'The words are shown'} under {i.see.map((id, n) => <span key={id}>{n ? ' and ' : ''}<a href={`#item-${id}`} className={textLink}>{WARNING_TEXT[id].title}</a></span>)}{i.quotes.length ? '' : ' above'}.</p> : null}
              {i.more ? <p className="mt-2 text-[13px] text-ink-faint">And in {i.more} more {i.more === 1 ? 'place' : 'places'}.</p> : null}
              {i.also ? <div className="mt-4"><p className="text-sm">The report also says:</p><Words q={i.also} of={d} /></div> : null}
              <Before item={i} previous={previous} />
            </li>
          ))}
        </ul>
      </section>
      {look.length ? (
        <section aria-labelledby="look">
          <h2 id="look" className="text-xl">Look here ({look.length})</h2>
          <p className="mt-1 text-sm text-ink-soft">We found words near these subjects and do not know what they mean. It can be nothing. The page tells you more.</p>
          <ul className="mt-2 divide-y divide-rule border-b border-rule">
            {look.map((i) => (
              <li key={i.id} id={`item-${i.id}`} className="scroll-mt-20 py-5">
                <h3 className="text-lg">{WARNING_TEXT[i.id].title}</h3>
                {i.narrow ? <p className="mt-1 text-sm text-ink-soft">The report says no here, but only for a part of the subject.</p> : null}
                {i.quotes.map((q, n) => <Words key={n} q={q} of={d} />)}
                {i.more ? <p className="mt-2 text-[13px] text-ink-faint">And in {i.more} more {i.more === 1 ? 'place' : 'places'}.</p> : null}
                {i.also ? <div className="mt-4"><p className="text-sm">The report also says:</p><Words q={i.also} of={d} /></div> : null}
                <Before item={i} previous={previous} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {none.length ? (
        <section aria-labelledby="none">
          <h2 id="none" className="text-xl">The report denies it, in these words ({none.length})</h2>
          <ul className="mt-2 divide-y divide-rule border-b border-rule">
            {none.map((i) => <li key={i.id} className="py-4"><Words q={i.quotes[0]} of={d} /><p className="mt-2 text-sm text-ink-soft">About: {WARNING_TEXT[i.id].title.replace(/^./, (c) => c.toLowerCase())}</p><Before item={i} previous={previous} /></li>)}
          </ul>
        </section>
      ) : null}
      {unknown.length ? (
        <section aria-labelledby="unknown">
          <h2 id="unknown" className="text-xl">We are not sure of anything about these ({unknown.length})</h2>
          <p className="mt-1 text-sm text-ink-soft">That does not mean there is none. We found no clear words for or against. It may still be in the report, in words our rules do not know, in a table or in a picture. Auditors of banks do not have to report on some of them.</p>
          <ul className="mt-3 list-disc space-y-1 pl-5">{unknown.map((i) => <li key={i.id}>{WARNING_TEXT[i.id].title}<Before item={i} previous={previous} /></li>)}</ul>
        </section>
      ) : null}
      {usual.map((i) => (
        <section key={i.id} aria-labelledby={i.id}>
          <h2 id={i.id} className="text-xl">{WARNING_TEXT[i.id].title}</h2>
          <p className="mt-1 text-sm text-ink-soft">{WARNING_TEXT[i.id].why}</p>
          <p className="mt-2">Read them on {[...new Map(i.quotes.map((q) => [q.place, q])).values()].map((q, n) => <span key={q.place}>{n ? ' and ' : ''}<Page of={d} page={q.page} /> ({WARNING_PLACES[q.place].toLowerCase()})</span>)}.</p>
        </section>
      ))}
      <section aria-labelledby="figures">
        <h2 id="figures" className="text-xl">Our checks on its figures</h2>
        {figures.state === 'NOT_READ' ? <p className="mt-2">We have not read the figures of this report yet. <Link href={`/documents/${encodeURIComponent(d.id)}/figures`} className={textLink}>Get its figures</Link>, and our accounting checks appear here.</p>
          : <><p className="mt-1 text-sm text-ink-soft">Worked out from the {figures.basis === 'CONSOLIDATED' ? 'group’s accounts' : 'accounts of the company alone'} in this report. It prints two years, so checks that need more years cannot run.</p>
            {figures.flags.length ? <div className="mt-4 space-y-4">{figures.flags.map((f) => <FlagCard key={f.id} flag={f} />)}</div> : <p className="mt-2">None of the checks we could run raised a flag. That is not a clean bill of health.</p>}</>}
      </section>
      <p><LinkButton href={`/documents/${encodeURIComponent(d.id)}`} variant="secondary">Back to the report</LinkButton></p>
    </div>
  );
}
