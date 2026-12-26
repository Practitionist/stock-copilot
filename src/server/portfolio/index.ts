import 'server-only';
import type { ImportPreview, PortfolioView } from '@/contracts';
import { Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { toRef } from '@/server/market/instruments';
import { getFxRate } from '@/server/market/prices';
import { isoDay } from '@/server/market/statements';
import { visibleLicences } from '@/server/policy';
import { forgetUnfollowed } from '@/server/whats-new/looks';
import { parseHoldingsCsv, type CsvRow } from './csv';
import { matchAll } from './match';
import { lotsByCompany, merged, together, type Held, type ImportMode, type Lot, type MergeMode } from './merge';
import { buildPortfolioView } from './view';

const MAX_PORTFOLIOS = 20;
const MAX_HOLDINGS = 500;
const notFound = () => new AppError('NOT_FOUND', 'We could not find that portfolio.');
export const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export async function listPortfolios(userId: string): Promise<{ id: string; name: string; holdings: number }[]> {
  const rows = await db.investorPortfolio.findMany({ where: { userId }, include: { _count: { select: { holdings: true } } }, orderBy: { createdAt: 'asc' } });
  return rows.map((p) => ({ id: p.id, name: p.name, holdings: p._count.holdings }));
}

export async function createPortfolio(userId: string, name: string): Promise<{ id: string; name: string }> {
  if ((await db.investorPortfolio.count({ where: { userId } })) >= MAX_PORTFOLIOS) throw new AppError('PLAN_LIMIT', `You can keep up to ${MAX_PORTFOLIOS} portfolios.`);
  try { return await db.investorPortfolio.create({ data: { userId, name }, select: { id: true, name: true } }); } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('CONFLICT', 'You already have a portfolio with that name.');
    throw e;
  }
}
export async function renamePortfolio(userId: string, id: string, name: string): Promise<void> {
  try { if ((await db.investorPortfolio.updateMany({ where: { id, userId }, data: { name } })).count === 0) throw notFound(); } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('CONFLICT', 'You already have a portfolio with that name.');
    throw e;
  }
}
export async function deletePortfolio(userId: string, id: string): Promise<void> {
  if ((await db.investorPortfolio.deleteMany({ where: { id, userId } })).count === 0) throw notFound();
  await forgetUnfollowed(userId);
}

export async function getPortfolio(userId: string, id: string): Promise<PortfolioView> {
  const [portfolio, preference, fx] = await Promise.all([
    db.investorPortfolio.findFirst({ where: { id, userId }, include: { holdings: { include: { instrument: true } } } }),
    db.userPreference.findUnique({ where: { userId }, select: { baseCurrency: true } }), getFxRate('USDINR'),
  ]);
  if (!portfolio) throw notFound();
  const ids = portfolio.holdings.map((h) => h.instrumentId);
  const [bars, theses] = await Promise.all([
    db.priceBar.findMany({ where: { instrumentId: { in: ids }, licence: { in: visibleLicences() } }, orderBy: [{ instrumentId: 'asc' }, { date: 'desc' }], distinct: ['instrumentId'] }),
    // A thesis with nothing to check yet (DRAFT) is still a written reason. A checked one for the same company wins.
    db.thesis.findMany({ where: { userId, instrumentId: { in: ids }, status: { not: 'ARCHIVED' } }, orderBy: { updatedAt: 'asc' }, select: { instrumentId: true, status: true } }),
  ]);
  const price = new Map(bars.map((b) => [b.instrumentId, { close: b.close.toNumber(), date: isoDay(b.date) }]));
  const thesis = new Map([...theses.filter((t) => t.status === 'DRAFT'), ...theses.filter((t) => t.status !== 'DRAFT')].map((t) => [t.instrumentId, t.status as string]));
  return buildPortfolioView({
    id: portfolio.id, name: portfolio.name, baseCurrency: preference?.baseCurrency === 'USD' ? 'USD' : 'INR', fx,
    holdings: portfolio.holdings.map((h) => ({ id: h.id, instrument: toRef(h.instrument), quantity: h.quantity.toNumber(), avgCost: h.avgCost.toNumber(), price: price.get(h.instrumentId) ?? null, thesisStatus: thesis.get(h.instrumentId) ?? null })),
  });
}

export type SaveResult = { saved: true } | { saved: false; held: Lot };
/**
 * Saves one holding. `ifHeld: 'ask'` changes nothing when the company is already there and returns what is held, so
 * the screen can show both and let the person choose. For 'add', `seen` is what they were shown: if it has changed
 * since, or the same request arrives twice, nothing is added.
 */
export async function setHolding(userId: string, portfolioId: string, input: { instrumentId: string } & Lot, { ifHeld = 'replace', seen = null }: { ifHeld?: MergeMode | 'ask'; seen?: Lot | null } = {}): Promise<SaveResult> {
  const { instrumentId } = input;
  const [portfolio, instrument] = await Promise.all([
    db.investorPortfolio.findFirst({ where: { id: portfolioId, userId }, select: { id: true, _count: { select: { holdings: true } }, holdings: { where: { instrumentId }, select: { quantity: true, avgCost: true } } } }),
    db.instrument.findUnique({ where: { id: instrumentId }, select: { id: true } }),
  ]);
  if (!portfolio) throw notFound();
  if (!instrument) throw new AppError('INVALID_INPUT', 'We do not know that company.');
  const old = portfolio.holdings[0];
  const held = old ? { quantity: old.quantity.toNumber(), avgCost: old.avgCost.toNumber() } : null;
  if (held && ifHeld === 'ask') return { saved: false, held };
  if (!held && portfolio._count.holdings >= MAX_HOLDINGS) throw new AppError('PLAN_LIMIT', `A portfolio can hold up to ${MAX_HOLDINGS} companies.`);
  if (ifHeld === 'add' && !sameLot(held, seen)) throw changed();
  const lot = held && ifHeld === 'add' ? together(held, input) : { quantity: input.quantity, avgCost: input.avgCost };
  const rows = await saveLots(Prisma.sql`SELECT ${portfolioId}::text AS id`, [{ instrumentId, lot, seen: held }], ifHeld === 'replace');
  if (rows.saved < 1) throw changed();
  return { saved: true };
}
/** Returns what was removed, so the screen can offer to put it back. */
export async function removeHolding(userId: string, portfolioId: string, holdingId: string): Promise<{ instrumentId: string } & Lot> {
  const [row] = await db.$queryRaw<{ instrumentId: string; quantity: Prisma.Decimal; avgCost: Prisma.Decimal }[]>`
    DELETE FROM holdings h USING investor_portfolios p WHERE h.id = ${holdingId} AND h.portfolio_id = ${portfolioId} AND p.id = h.portfolio_id AND p.user_id = ${userId}
    RETURNING h.instrument_id AS "instrumentId", h.quantity, h.avg_cost AS "avgCost"`;
  if (!row) throw new AppError('NOT_FOUND', 'We could not find that holding.');
  await forgetUnfollowed(userId);
  return { instrumentId: row.instrumentId, quantity: Number(row.quantity), avgCost: Number(row.avgCost) };
}

const changed = () => new AppError('CONFLICT', 'Your holdings changed since you looked, so nothing was saved. Check again, so that nothing is counted twice.');
const sameLot = (a: Lot | null | undefined, b: Lot | null | undefined) => (a?.quantity ?? null) === (b?.quantity ?? null) && (a?.avgCost ?? null) === (b?.avgCost ?? null);

/**
 * Writes every line in one statement: a query per line ran out of time once the database was far away. Unless
 * `overwrite` is set, a holding is only changed from the value the new one was worked out from (`seen`).
 */
async function saveLots(portfolio: Prisma.Sql, lines: { instrumentId: string; lot: Lot; seen: Lot | null }[], overwrite: boolean): Promise<{ portfolioId: string; saved: number }> {
  const values = Prisma.join(lines.map(({ instrumentId, lot, seen }) => Prisma.sql`(${instrumentId}::text, ${String(lot.quantity)}::numeric, ${String(lot.avgCost)}::numeric, ${seen ? String(seen.quantity) : null}::numeric, ${seen ? String(seen.avgCost) : null}::numeric)`));
  const [row] = await db.$queryRaw<{ portfolioId: string; saved: number }[]>`
    WITH p AS (${portfolio}), f (instrument_id, quantity, avg_cost, seen_quantity, seen_cost) AS (VALUES ${values}),
    done AS (
      INSERT INTO holdings AS h (id, portfolio_id, instrument_id, quantity, avg_cost, updated_at)
      SELECT gen_random_uuid()::text, p.id, f.instrument_id, round(f.quantity, 6), round(f.avg_cost, 6), now() FROM f, p
      ON CONFLICT (portfolio_id, instrument_id) DO UPDATE SET quantity = EXCLUDED.quantity, avg_cost = EXCLUDED.avg_cost, updated_at = now()
      WHERE ${overwrite} OR EXISTS (SELECT 1 FROM f WHERE f.instrument_id = h.instrument_id AND f.seen_quantity = h.quantity AND f.seen_cost = h.avg_cost)
      RETURNING 1)
    SELECT p.id AS "portfolioId", (SELECT count(*)::int FROM done) AS saved FROM p`;
  return row;
}

type Line = ImportPreview['rows'][number] & { typed: CsvRow['typed'] };
export interface ImportCheck extends ImportPreview { rows: Line[]; /** What the chosen portfolio holds already, by company. */ held: Held }

/** Reads the file and matches each line. Nothing is saved. */
export async function previewImport(csv: string, into?: { userId: string; name: string }): Promise<ImportCheck> {
  const { rows, error } = parseHoldingsCsv(csv);
  if (error) throw new AppError('INVALID_INPUT', error);
  if (rows.length > MAX_HOLDINGS) throw new AppError('INVALID_INPUT', `The file has more than ${MAX_HOLDINGS} rows.`);
  const [match, target] = await Promise.all([
    matchAll(rows),
    into ? db.investorPortfolio.findUnique({ where: { userId_name: { userId: into.userId, name: into.name } }, select: { holdings: { select: { instrumentId: true, quantity: true, avgCost: true } } } }) : null,
  ]);
  const out = rows.map((r): Line => {
    const found = match(r);
    const reason = found.match ? null : found.candidates.length > 0 ? 'More than one company could match. Choose the right one.' : 'We do not know this symbol.';
    return { line: r.line, rawSymbol: r.symbol, ...found, quantity: r.quantity, avgCost: r.avgCost, typed: r.typed, error: r.error ?? reason };
  });
  return {
    rows: out, valid: out.filter((r) => !r.error).length, invalid: out.filter((r) => r.error).length,
    held: Object.fromEntries((target?.holdings ?? []).map((h) => [h.instrumentId, { quantity: h.quantity.toNumber(), avgCost: h.avgCost.toNumber() }])),
  };
}

const matched = (r: Line): string | null => (r.error ? null : r.match?.id ?? null);
export interface ImportOptions { mode?: ImportMode; /** What the person was shown for companies they already held. Needed for 'add'. */ seen?: Held; /** The company a line is saved as. */ pick?: (r: Line) => string | null }
/**
 * Saves the valid lines of a file into a portfolio, making it if needed. Repeated lines for one company (several
 * lots) are added up at their weighted average cost. Companies already held are replaced, added to with `mode: 'add'`,
 * or left alone with `mode: 'keep'`.
 */
export async function confirmImport(userId: string, portfolioName: string, csv: string, { mode = 'replace', seen = {}, pick = matched }: ImportOptions = {}): Promise<{ portfolioId: string; imported: number; preview: ImportCheck }> {
  const [preview, portfolios] = await Promise.all([previewImport(csv, { userId, name: portfolioName }), db.investorPortfolio.findMany({ where: { userId }, select: { name: true } })]);
  const lots = lotsByCompany(preview.rows.flatMap((r) => { const id = pick(r); return id && r.quantity !== null && r.avgCost !== null ? [{ id, lot: { quantity: r.quantity, avgCost: r.avgCost } }] : []; }));
  if (lots.size === 0) throw new AppError('INVALID_INPUT', 'None of the lines can be imported. Check the reasons in the preview.');
  if (portfolios.length >= MAX_PORTFOLIOS && !portfolios.some((p) => p.name === portfolioName)) throw new AppError('PLAN_LIMIT', `You can keep up to ${MAX_PORTFOLIOS} portfolios.`);
  const { held } = preview;
  if (new Set([...Object.keys(held), ...lots.keys()]).size > MAX_HOLDINGS) throw new AppError('PLAN_LIMIT', `A portfolio can hold up to ${MAX_HOLDINGS} companies.`);
  if (mode === 'add' && [...lots.keys()].some((id) => !sameLot(held[id], seen[id]))) throw changed();

  const target = Prisma.sql`INSERT INTO investor_portfolios (id, user_id, name) VALUES (gen_random_uuid()::text, ${userId}, ${portfolioName}) ON CONFLICT (user_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id`;
  const lines = [...lots].filter(([id]) => mode !== 'keep' || !held[id]).map(([instrumentId, lot]) => ({ instrumentId, lot: held[instrumentId] && mode !== 'keep' ? merged(held[instrumentId], lot, mode) : lot, seen: held[instrumentId] ?? null }));
  if (lines.length === 0) throw new AppError('INVALID_INPUT', 'You already hold every company in this file, so there is nothing new to import.');
  const { portfolioId, saved } = await saveLots(target, lines, mode === 'replace');
  if (saved < lines.length) throw changed(); // another tab saved first; what it saved stays, and nothing is added twice
  return { portfolioId, imported: lines.length, preview };
}
