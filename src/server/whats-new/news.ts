import { amount } from '../../components/charts/amount.ts';
import type { InstrumentRef, MetricPoint, MetricSeries, RedFlag } from '../../contracts/company.ts';
import { METRICS } from '../../contracts/metrics.ts';
import { describeChange, direction, yearlyChanges, type Change } from '../../features/company/sections.ts';
import { formatDate, formatPeriod, shownUnit } from '../../lib/format.ts';
import { cautionsAmong } from '../finance/comparable.ts';
import type { State } from './state.ts';

/** What changed for the companies a person follows. Written by code from what we hold: no model, no price, no advice, and nothing is put in order of alarm. Pure. */
export interface Source { name: string; url: string | null }
export interface Move { key: string; label: string; plain: string; /** "₹1,200 crore, up 9.1% from ₹1,100 crore" */ text: string; /** Set when the measures of one year stand on different pages or in different reports. */ source?: Source | null }
export interface NewsItem {
  kind: 'year' | 'filed' | 'unread' | 'check' | 'reason' | 'said';
  title: string; text: string | null;
  /** The day or period it is about, in words. */ when: string | null;
  source: Source | null;
  /** A page of ours where it can be read in full. */ href: string | null;
  /** A reason that stopped holding. */ broken?: true;
  moves?: Move[];
}
export interface CompanyNews { instrument: Pick<InstrumentRef, 'id' | 'exchange' | 'symbol' | 'name' | 'entityType'>; items: NewsItem[]; /** Nothing was shown about it before. */ first: boolean; /** We have no figures of it, neither ours nor the person's own. */ noFigures: boolean; state: State }

export interface Reason { claimId: string; thesisId: string; text: string; holds: boolean; explanation: string | null; checkedAt: string | null; source: Source | null }
export interface SaidNews { mark: string; subject: string; result: string; said: string; reported: string; due: string | null; filingId: string }
export interface Known {
  instrument: CompanyNews['instrument'];
  points: readonly MetricPoint[]; checks: readonly RedFlag[];
  /** The newest shared filing. */ filings: readonly { title: string; filedAt: string | null; sourceUrl: string | null; source: string; type: string }[];
  unread: { filed: string; held: string } | null;
  reasons: readonly Reason[]; said: readonly SaidNews[];
}

/** "cash-behind-profit:ANNUAL:2026-03-31". The rule stays the same when a new year keeps the check raised. */
const ruleOf = (f: RedFlag) => f.id.split(':')[0]!;
const seriesOf = (points: readonly MetricPoint[]): MetricSeries[] => METRICS.flatMap((definition) => {
  const history = points.filter((p) => p.key === definition.key && p.periodType === 'ANNUAL').toSorted((a, b) => b.periodEnd.localeCompare(a.periodEnd));
  return history.length ? [{ definition, history, latest: history[0]! }] : [];
});
const day = (d: string) => d.slice(0, 10);
const newestYears = (points: readonly MetricPoint[]): Record<string, string> => {
  const years: Record<string, string> = {};
  for (const p of points) if (p.periodType === 'ANNUAL' && p.value !== null && !(years[p.key]! > day(p.periodEnd))) years[p.key] = day(p.periodEnd);
  return years;
};
export const stateOf = (k: Known): State => ({
  years: newestYears(k.points), checks: Object.fromEntries(k.checks.map((c) => [ruleOf(c), c.title.slice(0, 160)])),
  broken: k.reasons.filter((r) => !r.holds).map((r) => r.claimId).slice(0, 200), said: k.said.map((s) => s.mark).slice(0, 200),
  filed: k.filings.flatMap((f) => (f.filedAt ? [day(f.filedAt)] : [])).sort().at(-1) ?? null, unread: k.unread?.filed ?? null,
});

/** By whose rules a figure was made. Two years made by different rules are not a change of the company. */
const rulesOf = (p: MetricPoint) => (p.stated ? 'stated' : /US GAAP|IFRS/.exec(p.provenance?.source ?? '')?.[0] ?? '');
const MOST_MOVES = 4;
/** What to look at first in a lender. When one of these moved it is told, and before the rest. */
const LENDER_FIRST = ['gross_npa', 'net_npa', 'nim'];
const place = (c: Change) => { const i = LENDER_FIRST.indexOf(c.series.definition.key); return i < 0 ? LENDER_FIRST.length : i; };
/** How far apart two figures are, for any unit. A loss and a profit are further apart than any two of one sign. */
const distance = ({ before, after }: Change) => (before > 0 && after > 0 ? Math.abs(Math.log(after / before)) : before === after ? 0 : Infinity);

/** The newest year of a company against the one before: what moved most, by the rules of the company page. `fresh` limits it to measures that are new. */
function yearNews(k: Known, fresh: (key: string) => boolean): NewsItem | null {
  const changes = yearlyChanges(seriesOf(k.points)).filter((c) => fresh(c.series.definition.key));
  const [first] = changes;
  if (!first) {
    const alone = Object.entries(newestYears(k.points)).filter(([key]) => fresh(key)).map(([, end]) => end).sort().at(-1);
    const p = alone && k.points.find((x) => day(x.periodEnd) === alone && x.periodType === 'ANNUAL' && x.value !== null);
    return p ? { kind: 'year', title: `Figures for the year to ${formatPeriod(alone)}`, text: 'We hold no year before it that can be compared.', when: `Year to ${formatPeriod(alone)}`, source: sourceOf(p), href: companyPage(k) } : null;
  }
  const at = (c: Change) => [c.beforeEnd, c.afterEnd].map((end) => c.series.history.find((p) => p.periodEnd === end && p.value !== null)!);
  const alike = changes.filter((c) => { const [a, b] = at(c); return rulesOf(a!) === rulesOf(b!) && !cautionsAmong([a!, b!]).length; });
  const cautions = [...new Set(changes.flatMap((c) => cautionsAmong(at(c))))], otherRules = changes.length - alike.length > 0 && !cautions.length;
  const moved = alike.filter((c) => direction(c) !== 'flat').map((c, i) => ({ c, i, d: distance(c) })).sort((a, b) => place(a.c) - place(b.c) || b.d - a.d).slice(0, MOST_MOVES).sort((a, b) => place(a.c) - place(b.c) || a.i - b.i).map((x) => x.c);
  const show = (c: Change, v: number) => amount(v, shownUnit(c.series.definition.key, c.series.definition.unit), c.currency === 'USD' ? 'USD' : 'INR');
  const text = [
    !moved.length && alike.length ? 'The measures we compare barely moved.' : null, ...cautions,
    otherRules ? 'Some figures of the two years were made by different accounting rules, so they are not compared.' : null,
  ].filter(Boolean).join(' ');
  const from = moved.map((c) => sourceOf(at(c)[1]!)), oneSource = new Set(from.map((s) => JSON.stringify(s))).size < 2;
  return {
    kind: 'year', title: `Figures for the year to ${formatPeriod(first.afterEnd)}`, when: `Year to ${formatPeriod(first.afterEnd)}, against the year to ${formatPeriod(first.beforeEnd)}`,
    text: text || null, source: oneSource ? from[0] ?? sourceOf(at(first)[1]!) : null, href: `${companyPage(k)}#changed`,
    moves: moved.map((c, i) => ({ ...(oneSource ? {} : { source: from[i] }), key: c.series.definition.key, label: c.series.definition.label, plain: c.series.definition.plain, text: `${show(c, c.after)}, ${describeChange(c)}${/^from/.test(describeChange(c)) ? '. It was' : ' from'} ${show(c, c.before)}` })),
  };
}
const sourceOf = (p: MetricPoint): Source | null => (p.provenance ? { name: p.provenance.source, url: p.provenance.sourceUrl } : null);
/** The figure a check rests on, of the period it is about. */
const behind = (k: Known, c: RedFlag): Source | null => { const p = k.points.find((x) => c.metricKeys.includes(x.key) && day(x.periodEnd) === day(c.periodEnd) && x.value !== null); return p ? sourceOf(p) : null; };
const companyPage = ({ instrument: i }: Known) => `/companies/${encodeURIComponent(i.exchange)}/${encodeURIComponent(i.symbol)}`;

/** On a first visit only a filing of the last year is news. */
const RECENT_DAYS = 365;

/** What is new about one company. `base` is what was shown before; null shows the newest year instead. */
export function newsOf(k: Known, base: State | null, today: string): CompanyNews {
  const state = stateOf(k), items: NewsItem[] = [], noFigures = Object.keys(state.years).length === 0;
  const year = yearNews(k, (key) => !base || (state.years[key] ?? '') > (base.years[key] ?? ''));
  if (year) items.push(year);

  const since = base ? base.filed : new Date(Date.parse(today) - RECENT_DAYS * 86_400_000).toISOString().slice(0, 10);
  const newer = k.filings.filter((f) => f.filedAt && (!since || day(f.filedAt) > since)).toSorted((a, b) => b.filedAt!.localeCompare(a.filedAt!)), [filing] = newer;
  if (k.unread && (!base || base.unread !== k.unread.filed)) {
    const report = k.filings.find((f) => f.type === 'ANNUAL_REPORT' && f.sourceUrl);
    items.push({ kind: 'unread', title: `The annual report for the year to ${formatPeriod(k.unread.filed)} has been filed`, text: `Its figures are not in the data we read yet, so ours end in ${formatPeriod(k.unread.held)}.`, when: `Year to ${formatPeriod(k.unread.filed)}`, source: report ? { name: report.source, url: report.sourceUrl } : null, href: null });
  } else if (filing) {
    const others = newer.length - 1;
    items.push({ kind: 'filed', title: `${base ? 'New' : 'Newest'} filing: ${filing.title.replace(/\b\d{4}-\d{2}-\d{2}\b/g, formatPeriod)}`, text: others > 0 ? `And ${others} other ${others === 1 ? 'filing' : 'filings'} ${base ? 'since then' : 'in the last year'}.` : null, when: `Filed ${formatDate(filing.filedAt!)}`, source: { name: filing.source, url: filing.sourceUrl }, href: companyPage(k) });
  }

  for (const c of k.checks) if (!base?.checks[ruleOf(c)]) items.push({ kind: 'check', title: `${base ? 'An accounting check is now raised' : 'An accounting check is raised'}: ${lower(c.title)}`, text: c.explanation, when: `From the period to ${formatPeriod(c.periodEnd)}`, source: behind(k, c), href: `${companyPage(k)}#flags` });
  // A check that cannot be made any more says nothing, so only one with newer figures behind it counts as gone.
  if (base && year) for (const [rule, title] of Object.entries(base.checks)) if (!(rule in state.checks)) items.push({ kind: 'check', title: `An accounting check is no longer raised: ${lower(title)}`, text: 'The newest figures do not raise it.', when: year.when, source: year.source, href: `${companyPage(k)}#flags` });

  for (const r of k.reasons) {
    const was = base?.broken.includes(r.claimId) ?? false;
    if (r.holds ? !was : was) continue;
    items.push({ kind: 'reason', title: `${r.holds ? 'A reason you wrote down holds again' : 'A reason you wrote down no longer holds'}: “${r.text}”`, text: r.explanation, when: r.checkedAt ? `Checked ${formatDate(r.checkedAt)}` : null, source: r.source, href: `/theses/${encodeURIComponent(r.thesisId)}`, ...(r.holds ? {} : { broken: true }) });
  }
  for (const s of k.said) if (!base?.said.includes(s.mark)) items.push({ kind: 'said', title: `${s.subject}: ${s.result.charAt(0).toLowerCase()}${s.result.slice(1)} the company gave`, text: `The company said ${s.said}. It later reported ${s.reported}.`, when: s.due ? `For the period to ${formatPeriod(s.due)}` : null, source: { name: 'Your documents', url: null }, href: `/documents/${encodeURIComponent(s.filingId)}` });
  return { instrument: k.instrument, items, first: base === null, noFigures, state };
}
const lower = (s: string) => (/^\p{Lu}\p{Ll}/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
