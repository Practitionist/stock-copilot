import { formatDate, formatPeriod } from '@/lib/format';
import { Explore } from './explore';
import { timeRows } from './geometry/marks';

export type EventTone = 'up' | 'warn' | 'down' | 'mute';
export interface TimelineEvent { id: string; date: string; title: string; /** The result in a word: "Intact", "Filed". */ status: string; tone: EventTone; detail?: string }
const WORD_COLOR: Record<EventTone, string> = { up: 'var(--up)', warn: 'var(--warn)', down: 'var(--down)', mute: 'var(--ink-soft)' };

/** Same outlines as StatusMark, so a state looks alike everywhere and reads without colour. */
function Mark({ tone }: { tone: EventTone }) {
  const fill = WORD_COLOR[tone];
  const ring = { stroke: 'var(--viz-paper)', strokeWidth: 2, fill };
  if (tone === 'up') return <circle r="8" {...ring} />;
  if (tone === 'warn') return <path d="M0-9.5 9.5 7.5H-9.5Z" {...ring} strokeLinejoin="round" />;
  if (tone === 'down') return <><rect x="-8" y="-8" width="16" height="16" {...ring} /><path d="m-3-3 6 6m0-6-6 6" stroke="var(--viz-paper)" strokeWidth="2" /></>;
  return <circle r="6" fill="var(--viz-paper)" stroke={fill} strokeWidth="2.5" />;
}
/** Checks or filings at their true distance in time, oldest on the left. */
export function Timeline({ label, events }: { label: string; events: readonly TimelineEvent[] }) {
  if (events.length === 0) return <p className="text-ink-soft">Nothing has happened yet.</p>;
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const placed = timeRows(sorted.map((e) => e.date), 7);
  const rows = Math.max(...placed.map((p) => p.row)) + 1;
  const height = 22 + rows * 26;
  const y = (row: number) => height - 18 - row * 26;
  const pad = (x: number) => 3 + x * 0.94;
  // Name the months that fit, working back from the newest, first at phone width and then in the room that is left.
  const named: { i: number; narrow: boolean }[] = [];
  for (const [narrow, width] of [[true, 300], [false, 470]] as const) {
    for (let i = placed.length - 1; i >= 0; i -= 1) {
      if (named.every((n) => Math.abs(placed[n.i]!.x - placed[i]!.x) * 0.94 >= (64 / width) * 100)) named.push({ i, narrow });
    }
  }
  return (
    <Explore label={label} height={height} highlight="box" below={24}
      keys={[{ name: 'What happened', words: true }, { name: 'Result' }]}
      rows={sorted.map((e) => ({ label: formatDate(e.date), cells: [{ text: e.title }, { text: e.status }] }))}
      boxes={placed.map((p) => ({ x: pad(p.x), y: y(p.row), w: 0, h: 0 }))}>
      <svg width="100%" height={height} className="absolute inset-0 overflow-visible">
        <line x1="0" x2="100%" y1={height} y2={height} stroke="var(--viz-axis)" shapeRendering="crispEdges" />
        {placed.map((p, i) => <line key={sorted[i]!.id} x1={`${pad(p.x)}%`} x2={`${pad(p.x)}%`} y1={y(p.row)} y2={height} stroke="var(--viz-axis)" shapeRendering="crispEdges" />)}
        {placed.map((p, i) => <svg key={sorted[i]!.id} x={`${pad(p.x)}%`} y={y(p.row)} overflow="visible"><Mark tone={sorted[i]!.tone} /></svg>)}
        {named.map(({ i, narrow }) => <text key={sorted[i]!.id} className={narrow ? undefined : 'viz-wide'} x={`${pad(placed[i]!.x)}%`} y={height + 19} textAnchor={placed[i]!.x < 5 ? 'start' : placed[i]!.x > 95 ? 'end' : 'middle'} dx={placed[i]!.x < 5 ? -11 : placed[i]!.x > 95 ? 11 : 0}>{formatPeriod(sorted[i]!.date)}</text>)}
      </svg>
    </Explore>
  );
}
