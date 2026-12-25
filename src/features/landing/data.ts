import 'server-only';
import { unstable_cache } from 'next/cache';
import type { Citation, ResolvedBoard } from '@/contracts';
import { METRIC_BY_KEY } from '@/contracts';
import { blockOfChange } from '@/features/boards/changes';
import { factFrom } from '@/features/company/figures';
import { shortName } from '@/features/company/name';
import { toInstrument } from '@/features/company/queries';
import { withoutDatabase } from '@/lib/database-url';
import { db } from '@/server/db';
import type { ScenarioYear } from '@/server/finance/scenario';
import { log } from '@/server/lib/log';
import { marketService } from '@/server/market';
import { mergersOf } from '@/server/market/providers/sec/india';
import { answerOnBoard, type BoardAnswer } from './answer';
import { DEMO_QUESTIONS, FLOW_QUESTION, TALK, WHAT_IF_QUESTION } from './questions';

export type Fact = Extract<Citation, { type: 'fact' }>;
export interface Demo extends BoardAnswer { id: string; /** The block each change is about, in the order of `changes`. */ blockFor: (string | null)[] }
export interface Order { text: string; changes: string[]; board: ResolvedBoard }
export interface WhatIf { question: string; board: ResolvedBoard; /** What the sums start from, so that they can be done in the browser. */ years: ScenarioYear[]; mergers: { on: string; name: string }[] }
export interface Covered { id: string; name: string; country: 'IN' | 'US'; href: string }
export interface LandingData {
  demos: Demo[]; facts: { company: string; label: string; fact: Fact }[];
  talk: { board: ResolvedBoard; orders: Order[] } | null; flow: BoardAnswer | null; whatIf: WhatIf | null;
  covered: Covered[]; free: { quick: number } | null;
}

const demo = async ({ id, question }: (typeof DEMO_QUESTIONS)[number]): Promise<Demo | null> => {
  const made = await answerOnBoard(question);
  return made && { id, ...made.answer, blockFor: made.answer.changes.map((c) => blockOfChange(c, made.answer.board)) };
};
/** Only the block a section is about, so the page does not carry the rest. */
const only = (board: ResolvedBoard, type: ResolvedBoard['blocks'][number]['type']): ResolvedBoard => ({ ...board, blocks: board.blocks.filter((b) => b.type === type).slice(0, 1) });

async function talk(): Promise<LandingData['talk']> {
  const start = await answerOnBoard(TALK.question);
  if (!start) return null;
  const orders = await Promise.all(TALK.orders.map(async (text) => { const r = await answerOnBoard(text, start.open); return r && { text, changes: r.answer.changes, board: only(r.answer.board, 'chart') }; }));
  return { board: only(start.answer.board, 'chart'), orders: orders.filter((o) => o !== null) };
}

const FACTS = [['NSE:INFY', 'revenue'], ['NSE:WIPRO', 'net_margin'], ['NSE:HDFCBANK', 'gross_npa']] as const;
async function facts(): Promise<LandingData['facts']> {
  const found = await Promise.all(FACTS.map(async ([id, key]) => {
    const [company, history] = await Promise.all([marketService.getInstrument(id), marketService.getMetrics(id, [key], { periodType: 'ANNUAL', limit: 1 })]);
    const definition = METRIC_BY_KEY.get(key)!;
    const fact = company && factFrom({ definition, history, latest: history[0] ?? null }, 'last', undefined, `${id}-${key}`);
    return fact && { company: shortName(company), label: definition.label, fact: { ...fact, label: `${shortName(company)}: ${fact.label}` } };
  }));
  return found.filter((f) => f !== null);
}

async function whatIf(): Promise<WhatIf | null> {
  const made = await answerOnBoard(WHAT_IF_QUESTION);
  const id = made?.answer.board.companies[0]?.id;
  if (!made || !id) return null;
  const lines = await marketService.getStatementLines(id, { periodType: 'ANNUAL', limit: 6 });
  return { question: WHAT_IF_QUESTION, board: only(made.answer.board, 'scenario'), years: lines.map(({ periodEnd, currency, values, breaks }) => ({ periodEnd, currency, values, breaks })), mergers: [...mergersOf(id)] };
}

async function covered(): Promise<Covered[]> {
  const rows = await db.instrument.findMany({ where: { coverage: true, statements: { some: {} } }, orderBy: [{ country: 'asc' }, { name: 'asc' }], take: 100 });
  return rows.map((r) => ({ id: r.id, name: shortName(toInstrument(r)), country: r.country === 'IN' ? 'IN' : 'US', href: `/companies/${encodeURIComponent(r.exchange)}/${encodeURIComponent(r.symbol)}` }));
}

const load = unstable_cache(async (): Promise<LandingData> => {
  const [demos, talking, flow, scenario, numbers, companies, free] = await Promise.all([
    Promise.all(DEMO_QUESTIONS.map(demo)), talk(), answerOnBoard(FLOW_QUESTION), whatIf(), facts(), covered(), db.plan.findUnique({ where: { id: 'free' }, select: { quickPerMonth: true, active: true } }),
  ]);
  const known = demos.filter((d) => d !== null);
  // Throwing keeps an empty database out of the cache, so the page recovers as soon as figures are loaded.
  if (known.length === 0) throw new Error('No question on the front page has figures');
  return { demos: known, talk: talking, flow: flow && { ...flow.answer, board: only(flow.answer.board, 'moneyFlow') }, whatIf: scenario, facts: numbers, covered: companies, free: free?.active ? { quick: free.quickPerMonth } : null };
}, ['landing-v8'], { revalidate: 3600 });

const WAIT_MS = 5000;
/** Null when the database is missing, down, empty or slow. The page has a version without figures for that. */
export async function landingData(): Promise<LandingData | null> {
  if (withoutDatabase()) return null;
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([load(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Timed out')), WAIT_MS); })]);
  } catch (e) {
    log.warn('landing.figures_unavailable', { reason: e instanceof Error ? e.message.slice(0, 200) : 'unknown' });
    return null;
  } finally { clearTimeout(timer); }
}
