import { ChartFrame } from '@/components/charts/chart-frame';
import { eventsTable } from '@/components/charts/tables';
import { Timeline, type TimelineEvent } from '@/components/charts/timeline';
import { AsOf } from '@/components/data/as-of';
import { externalUrl } from '@/components/data/safe-url';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import type { CompanyEvent, FilingSummary, GuidanceView } from '@/contracts';
import { formatDate } from '@/lib/format';

const LIST = 'divide-y divide-rule border-y border-rule';
const TYPE: Record<string, string> = { ANNUAL_REPORT: 'Annual report', QUARTERLY_REPORT: 'Quarterly report', CURRENT_REPORT: 'Company announcement', TRANSCRIPT: 'Call transcript', PRESENTATION: 'Presentation', OTHER: 'Document' };
const SHOWN = 6;
/** Stored titles carry dates such as 2026-03-31. */
const titleOf = (f: FilingSummary) => f.title.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => formatDate(d));

function FilingRow({ f }: { f: FilingSummary }) {
  const url = externalUrl(f.sourceUrl);
  return (
    <li className="py-2.5">
      {url ? <a href={url} target="_blank" rel="noreferrer" className="font-semibold break-words text-pen underline-offset-4 hover:underline">{titleOf(f)}<span className="sr-only"> (opens the source in a new tab)</span></a> : <span className="font-semibold break-words">{titleOf(f)}</span>}
      <p className="text-[13px] text-ink-faint">{[TYPE[f.type] ?? 'Document', f.form, f.filedAt ? `filed ${formatDate(f.filedAt)}` : null, f.status === 'INDEXED' ? 'you can ask about its text' : null].filter(Boolean).join(' · ')}</p>
    </li>
  );
}
export function Documents({ filings }: { filings: FilingSummary[] }) {
  if (filings.length === 0) return <p className="text-ink-soft">We hold no documents for this company yet.</p>;
  // Reports matter more than notices, and there can be dozens of notices.
  const reports = filings.filter((f) => f.type !== 'CURRENT_REPORT'), notices = filings.filter((f) => f.type === 'CURRENT_REPORT');
  const [first, more] = [reports.slice(0, SHOWN), [...reports.slice(SHOWN), ...notices]];
  return (
    <>
      {first.length > 0 ? <ul className={LIST}>{first.map((f) => <FilingRow key={f.id} f={f} />)}</ul> : null}
      {more.length > 0 ? <details className="mt-2"><summary className="min-h-11 cursor-pointer py-3 text-pen">{first.length ? `Show ${more.length} more, including announcements` : `Show ${more.length} announcements`}</summary><ul className={LIST}>{more.map((f) => <FilingRow key={f.id} f={f} />)}</ul></details> : null}
    </>
  );
}

const PROMISE: Record<GuidanceView['status'], { word: string; tone: BadgeTone }> = { OPEN: { word: 'Not due yet', tone: 'neutral' }, MET: { word: 'Met', tone: 'up' }, MISSED: { word: 'Missed', tone: 'down' }, DROPPED: { word: 'No longer mentioned', tone: 'warn' }, UNVERIFIABLE: { word: 'Cannot be checked', tone: 'neutral' } };
export function Promises({ items }: { items: GuidanceView[] }) {
  if (items.length === 0) return <p className="text-ink-soft">We have not recorded any management targets from this company&rsquo;s documents yet. That does not mean it has set none.</p>;
  return (
    <ul className={LIST}>
      {items.map((g) => {
        const url = externalUrl(g.filing.sourceUrl);
        return (
          <li key={g.id} className="py-3">
            <p className="flex flex-wrap items-center gap-2"><Badge tone={PROMISE[g.status].tone}>{PROMISE[g.status].word}</Badge><strong>{g.topic}</strong>{g.targetPeriod ? <span className="text-ink-soft">for {g.targetPeriod}</span> : null}</p>
            <blockquote className="mt-2 border-l-2 border-rule-strong pl-3 break-words">{g.quote}</blockquote>
            {g.explanation ? <p className="mt-1 text-ink-soft">{g.explanation}</p> : null}
            <p className="mt-1 text-[13px] text-ink-faint">{url ? <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-4">{g.filing.title}</a> : g.filing.title}{g.filing.filedAt ? `, filed ${formatDate(g.filing.filedAt)}` : ''}</p>
          </li>
        );
      })}
    </ul>
  );
}

export function Events({ events, today }: { events: CompanyEvent[]; today: string }) {
  if (events.length === 0) return <p className="text-ink-soft">We hold no dates for this company yet.</p>;
  const ahead = events.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date)), past = events.filter((e) => e.date < today).slice(0, 8);
  const row = (e: CompanyEvent) => <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5"><span className="min-w-0 break-words">{e.title}</span><AsOf date={e.date} label="" source={e.provenance.source} sourceUrl={e.provenance.sourceUrl} /></li>;
  return (
    <div className="space-y-4">
      {ahead.length > 0 ? <div><h3 className="text-lg">Coming up</h3><ul className={`mt-1 ${LIST}`}>{ahead.map(row)}</ul></div> : null}
      {past.length > 0 ? <div><h3 className="text-lg">Recent</h3><ul className={`mt-1 ${LIST}`}>{past.map(row)}</ul></div> : null}
    </div>
  );
}

const TWO_YEARS = 2 * 366 * 86_400_000;
/** Reports and announcements at their distance in time. Two years of them, or more when a company files once a year. */
export function FilingTimeline({ name, filings, events }: { name: string; filings: FilingSummary[]; events: CompanyEvent[] }) {
  const all = [
    ...filings.filter((f) => f.filedAt && f.type !== 'CURRENT_REPORT').map((f): TimelineEvent => ({ id: f.id, date: f.filedAt!.slice(0, 10), title: titleOf(f), status: 'Filed', tone: 'mute' })),
    ...events.map((e): TimelineEvent => ({ id: e.id, date: e.date.slice(0, 10), title: e.title, status: 'Announced', tone: 'mute' })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const newest = all[0];
  if (!newest) return null;
  const recent = all.filter((e) => Date.parse(newest.date) - Date.parse(e.date) < TWO_YEARS);
  const shown = (recent.length >= 5 ? recent : all).slice(0, 16);
  if (shown.length < 2) return null;
  const caption = `${name}, reports and dates`;
  return <ChartFrame title={`Last report: ${formatDate(all.find((e) => e.status === 'Filed')?.date ?? newest.date)}`} subtitle="Point at a mark, or use the arrow keys, to see what was filed." source={{ name: null }} table={eventsTable(caption, shown)}><Timeline label={caption} events={shown} /></ChartFrame>;
}
