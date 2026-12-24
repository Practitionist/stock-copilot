import 'server-only';
import { z } from 'zod';
import type { GuidanceView } from '@/contracts';
import { isMetricKey, METRIC_BY_KEY, METRICS } from '@/contracts/metrics';
import type { Prisma } from '@/generated/prisma/client';
import { defaultDeps } from '@/server/ai/deps';
import { EvidenceLedger } from '@/server/ai/evidence/ledger';
import { GUIDANCE_EXTRACT } from '@/server/ai/prompts';
import { runTask } from '@/server/ai/task';
import { METRIC_GUIDE } from '@/server/ai/tools/market-tools';
import type { AiDeps } from '@/server/ai/types';
import { quoteIsVerbatim } from '@/server/ai/validation/answer';
import { extractNumbers, normaliseText, type ExtractedNumber } from '@/server/ai/validation/grounding';
import { findTerms } from '@/server/ai/validation/terms';
import { displayName } from '@/lib/company-name';
import { db } from '@/server/db';
import { log } from '@/server/lib/log';
import { followersOf, notify } from '@/server/notifications';
import { dueDateFor, mayHoldGuidance, periodSpan, resolvePromise } from './rules';

interface Options { deps?: AiDeps; configured?: boolean; today?: Date; /** Start no new batch after this time (epoch ms). */ deadline?: number }
export type ExtractResult = { status: 'done'; /** False when some passages are still unread. */ complete: boolean; found: number; saved: number; dropped: number } | { status: 'skipped'; reason: 'already_done' | 'private_upload' | 'no_text' | 'not_configured' | 'budget' | 'failed' | 'no_consent' | 'out_of_time' };

const itemSchema = z.object({ passageId: z.string().max(8), quote: z.string().min(12).max(700), topic: z.string().min(2).max(80), targetPeriod: z.string().max(60).nullable(), metricKey: z.string().max(40).nullable(), targetLow: z.number().nullable(), targetHigh: z.number().nullable() });
const extractSchema = z.object({ items: z.array(itemSchema).max(12) });
type Item = z.infer<typeof itemSchema>;
const BATCH = 6;
const MAX_BATCHES = 6;

/** "₹1,200-1,300 crore": the unit written once belongs to both numbers. */
function quotedNumbers(quote: string): ExtractedNumber[] {
  const text = normaliseText(quote);
  const all = extractNumbers(text);
  return all.map((n, i) => {
    const next = all[i + 1];
    const joined = next && /^\s*(?:[-–—]|to|and)?\s*$/i.test(text.slice(n.end, next.index));
    if (!joined) return n;
    const bare = n.multiplier === 1 && !n.isPercent && !n.isMultiple;
    return {
      ...n, currency: n.currency ?? next.currency,
      ...(bare && next.multiplier !== 1 ? { multiplier: next.multiplier, value: n.value * next.multiplier } : {}), ...(bare && next.isPercent ? { isPercent: true } : {}), ...(bare && next.isMultiple ? { isMultiple: true } : {}),
    };
  });
}

const AMOUNT_KEYS = METRICS.filter((m) => m.unit === 'currency').map((m) => m.key);
/** Management gives targets in the currency the company reports in, which is not always the share's. */
async function reportingCurrency(deps: AiDeps, instrument: { id: string; currency: string }): Promise<'INR' | 'USD'> {
  const points = await deps.market.getMetrics(instrument.id, AMOUNT_KEYS, { periodType: 'ANNUAL', limit: 1 });
  const newest = [...points].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd)).find((p) => p.value !== null && p.currency !== null);
  return (newest?.currency ?? instrument.currency) === 'USD' ? 'USD' : 'INR';
}

type Target = { metricKey: string | null; targetLow: number | null; targetHigh: number | null };
/**
 * A target counts only when the quote names the metric and holds the numbers, in a unit and currency
 * that fit it. Anything else keeps the quote but drops the target, so it is never marked met or missed.
 */
export function verifiedTarget(item: Pick<Item, 'quote' | 'metricKey' | 'targetLow' | 'targetHigh'>, currency: 'INR' | 'USD'): Target {
  const none: Target = { metricKey: null, targetLow: null, targetHigh: null };
  const { metricKey } = item;
  if (!metricKey || !isMetricKey(metricKey) || !findTerms(item.quote).some((t) => t.keys.has(metricKey))) return none;
  const unit = METRIC_BY_KEY.get(metricKey)!.unit;
  const fits = quotedNumbers(item.quote).filter((n) => {
    if (n.isPoints || n.context !== 'value') return false;
    if (unit === 'percent') return n.isPercent;
    if (n.isPercent) return false;
    if (unit !== 'currency') return n.currency === null && n.multiplier === 1;
    // Crore and lakh are only ever rupees here; any other amount must say its currency.
    const rupeeWord = /\b(?:lakhs?|lacs?|crores?|cr)\b/i.test(item.quote);
    return (n.currency ?? (rupeeWord ? 'INR' : null)) === currency && (n.multiplier !== 1 || n.currency !== null);
  });
  const written = (v: number) => fits.some((n) => Math.abs(Math.abs(n.value) - Math.abs(v)) <= 1e-9 * Math.max(1, Math.abs(v)));
  const values = [item.targetLow, item.targetHigh].filter((v): v is number => v !== null);
  if (!values.length || !values.every(written)) return none;
  // Two ends of one range are close together. A gap of ten times means one of them lost its unit.
  if (values.length === 2 && Math.max(...values.map(Math.abs)) > 10 * Math.min(...values.map(Math.abs))) return none;
  return { metricKey, targetLow: values.length === 2 ? Math.min(...values) : item.targetLow, targetHigh: values.length === 2 ? Math.max(...values) : item.targetHigh };
}

const progressSchema = z.object({ batch: z.number(), batches: z.number(), saved: z.literal(true) });
/**
 * Batches whose promises are safely stored. A finished model call is not enough: the server can stop
 * between the answer and the save, so the mark is written in the same transaction as the promises.
 */
async function savedBatches(filingId: string, batches: number): Promise<Set<number>> {
  const runs = await db.aiRun.findMany({ where: { kind: 'GUIDANCE_EXTRACT', status: 'SUCCEEDED', input: { path: ['filingId'], equals: filingId } }, select: { input: true } });
  return new Set(runs.flatMap((r) => { const p = progressSchema.safeParse(r.input); return p.success && p.data.batches === batches ? [p.data.batch] : []; }));
}

/** Reads one shared filing for management's own promises, a few passages at a time. Safe to stop and repeat at any point. */
export async function extractGuidance(filingId: string, options: Options = {}): Promise<ExtractResult> {
  const deps = options.deps ?? defaultDeps();
  const filing = await db.filing.findUnique({ where: { id: filingId }, include: { instrument: true } });
  // Promises are shown to everyone who opens the company, so a private upload must never feed them.
  if (!filing?.instrument || filing.ownerUserId) return { status: 'skipped', reason: 'private_upload' };
  const instrument = filing.instrument;
  const candidates = (await deps.filings.getChunks(filingId, null)).filter((c) => mayHoldGuidance(c.text)).slice(0, BATCH * MAX_BATCHES);
  const batches = Math.ceil(candidates.length / BATCH);
  const saved = await savedBatches(filingId, batches);
  if (!batches) {
    // Remembered, so the backlog does not open this filing again every night.
    if (!saved.size) await db.aiRun.create({ data: { kind: 'GUIDANCE_EXTRACT', status: 'SUCCEEDED', instrumentId: instrument.id, input: { filingId, batch: 0, batches: 0, saved: true }, finishedAt: new Date() } });
    return { status: 'skipped', reason: 'no_text' };
  }
  if (saved.size >= batches) return { status: 'skipped', reason: 'already_done' };

  const country = instrument.country === 'US' ? 'US' as const : 'IN' as const;
  const currency = await reportingCurrency(deps, instrument);
  const total = { found: 0, saved: 0 };
  let finished = saved.size;
  for (let batch = 0; batch < batches; batch += 1) {
    if (saved.has(batch)) continue;
    if (options.deadline && Date.now() > options.deadline) return finished > saved.size ? { status: 'done', complete: false, ...total, dropped: total.found - total.saved } : { status: 'skipped', reason: 'out_of_time' };
    const ledger = new EvidenceLedger();
    const blocks = candidates.slice(batch * BATCH, (batch + 1) * BATCH).flatMap((c) => ledger.addPassage(c) ?? []).map(ledger.passageBlock);
    const input = { filingId, batch, batches };
    const result = await runTask({
      kind: 'GUIDANCE_EXTRACT', purpose: 'guidance.extract', prompt: GUIDANCE_EXTRACT, output: extractSchema, runtime: deps.runtime, userId: null, instrumentId: instrument.id, configured: options.configured,
      message: `Company: ${instrument.name}\nMetrics: ${METRIC_GUIDE}\nPercent metrics use 20 for 20%. Amounts are in full units.\n\n${blocks.join('\n')}`, auditInput: input,
    });
    if (!result.ok) {
      if (finished === saved.size) return { status: 'skipped', reason: result.reason };
      return { status: 'done', complete: false, ...total, dropped: total.found - total.saved };
    }
    const verified = result.output.items.flatMap((item) => {
      const passage = ledger.passages.get(item.passageId)?.passage;
      return passage && quoteIsVerbatim(item.quote, passage.text) && mayHoldGuidance(item.quote) ? [{ item, passage }] : [];
    });
    total.found += result.output.items.length;
    total.saved += await db.$transaction(async (tx) => {
      // One writer per filing, so two jobs reading it at once cannot store the same promise twice.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`guidance:${filingId}`}, 0))`;
      const known = new Set((await tx.guidanceItem.findMany({ where: { filingId }, select: { quote: true } })).map((g) => g.quote));
      const data = verified.filter(({ item }) => !known.has(item.quote) && known.add(item.quote)).map(({ item, passage }) => {
        const period = item.targetPeriod && quoteIsVerbatim(item.targetPeriod, item.quote) ? item.targetPeriod : null;
        return { instrumentId: instrument.id, filingId, chunkId: passage.chunkId, topic: item.topic, quote: item.quote, targetPeriod: period, dueDate: dueDateFor(period, country), ...verifiedTarget(item, currency) };
      });
      if (data.length) await tx.guidanceItem.createMany({ data });
      await tx.aiRun.update({ where: { id: result.runId }, data: { input: { ...input, saved: true } } });
      return data.length;
    });
    finished += 1;
  }
  log.info('guidance.extracted', { filingId, ...total });
  return { status: 'done', complete: true, ...total, dropped: total.found - total.saved };
}

/** Compares open promises with reported figures and tells followers once when one is settled. */
export async function resolveGuidance(instrumentId: string, options: Options = {}): Promise<{ checked: number; settled: number }> {
  const deps = options.deps ?? defaultDeps();
  const today = options.today ?? new Date();
  const [instrument, open] = await Promise.all([db.instrument.findUnique({ where: { id: instrumentId } }), db.guidanceItem.findMany({ where: { instrumentId, status: 'OPEN' } })]);
  if (!instrument || !open.length) return { checked: 0, settled: 0 };
  const keys = [...new Set(open.flatMap((g) => (g.metricKey ? [g.metricKey] : [])))];
  const points = keys.length ? (await Promise.all((['ANNUAL', 'QUARTER'] as const).map((periodType) => deps.market.getMetrics(instrumentId, keys, { periodType, limit: 12 })))).flat() : [];
  const currency = await reportingCurrency(deps, instrument);
  let settled = 0;
  const news: { id: string; topic: string; status: string; explanation: string }[] = [];
  for (const g of open) {
    // The target is checked again against the quote, so promises stored under older, looser rules are safe too.
    const r = resolvePromise({ ...verifiedTarget(g, currency), dueDate: g.dueDate, span: periodSpan(g.targetPeriod, g.quote) }, points, today, currency);
    if (r.status === 'OPEN') continue;
    const { count } = await db.guidanceItem.updateMany({ where: { id: g.id, status: 'OPEN' }, data: { status: r.status, resolution: { explanation: r.explanation, observed: r.observed, periodEnd: r.periodEnd, checkedAt: today.toISOString() } satisfies Prisma.InputJsonObject } });
    if (!count) continue;
    settled += 1;
    if (r.status !== 'UNVERIFIABLE') news.push({ id: g.id, topic: g.topic, status: r.status, explanation: r.explanation });
  }
  if (news.length) {
    const followers = await followersOf(instrumentId);
    const href = `/companies/${encodeURIComponent(instrument.exchange)}/${encodeURIComponent(instrument.symbol)}`;
    await notify(followers.flatMap((userId) => news.map((n) => ({ userId, type: 'GUIDANCE_RESOLVED' as const, href, dedupeKey: `guidance:${n.id}`, title: `${displayName(instrument.name)}: a management target was ${n.status === 'MET' ? 'met' : 'missed'}`, body: `${n.topic}. ${n.explanation}` }))));
  }
  return { checked: open.length, settled };
}

export async function listGuidance(instrumentId: string): Promise<GuidanceView[]> {
  const rows = await db.guidanceItem.findMany({ where: { instrumentId, filing: { ownerUserId: null } }, include: { filing: true }, orderBy: { createdAt: 'desc' }, take: 50 });
  return rows.map((g) => ({
    id: g.id, topic: g.topic, quote: g.quote, targetPeriod: g.targetPeriod, status: g.status as GuidanceView['status'], explanation: z.object({ explanation: z.string() }).safeParse(g.resolution).data?.explanation ?? null,
    filing: { id: g.filing.id, type: g.filing.type, form: g.filing.form, title: g.filing.title, periodEnd: g.filing.periodEnd?.toISOString().slice(0, 10) ?? null, filedAt: g.filing.filedAt?.toISOString() ?? null, sourceUrl: g.filing.sourceUrl, status: g.filing.status, isUpload: false },
  }));
}
export const guidanceService = { extractGuidance, resolveGuidance, listGuidance };
