import 'server-only';
import type { MarketService } from '@/contracts';
import { runScreen } from '@/server/screener/index';
import { getCompany } from './company';
import { getInstrument, searchInstruments } from './instruments';
import { getMetrics, getRedFlags } from './metrics';
import { getStatementLines } from './statement-lines';
import { getBars, getFxRate, getQuote } from './prices';

/** Other modules import market data only from here. */
export const marketService: MarketService = { searchInstruments, getInstrument, getQuote, getMetrics, getStatementLines, getRedFlags, getCompany, runScreen, getFxRate, getBars };
export { loadCompany, type CompanyPage } from './company';
export { resolveInstrument } from './instruments';
