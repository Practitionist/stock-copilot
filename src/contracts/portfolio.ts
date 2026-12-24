import { z } from 'zod';
import type { InstrumentRef } from './company.ts';

export const holdingInputSchema = z.object({ instrumentId: z.string().max(40), quantity: z.number().positive().max(1e10), avgCost: z.number().nonnegative().max(1e10) });
export const csvImportSchema = z.object({ portfolioName: z.string().trim().min(1).max(60), csv: z.string().min(5).max(500_000), confirm: z.boolean().default(false) });
export interface ImportPreview { rows: { line: number; rawSymbol: string; match: InstrumentRef | null; candidates: InstrumentRef[]; quantity: number | null; avgCost: number | null; error: string | null }[]; valid: number; invalid: number }
export interface HoldingView { id: string; instrument: InstrumentRef; quantity: number; avgCost: number; price: number | null; value: number | null; valueBase: number | null; weightPct: number | null; gainPct: number | null; hasThesis: boolean; thesisStatus: string | null }
export interface PortfolioView { id: string; name: string; baseCurrency: 'INR' | 'USD'; totalBase: number | null; pricedCount: number; fxAsOf: string | null; holdings: HoldingView[]; bySector: { sector: string; weightPct: number }[]; observations: string[]; dataGaps: string[] }
