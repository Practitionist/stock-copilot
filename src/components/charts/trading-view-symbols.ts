/**
 * TradingView does not allow NSE listings inside its free widget, but does allow most of the same companies on BSE.
 * Each symbol here was loaded once in the widget on 24 Dec 2026 and showed daily candles under the right company name.
 * Add one only after doing the same: a BSE symbol can belong to a different company.
 */
export const BSE_CHECKED: ReadonlySet<string> = new Set([
  'RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN', 'BHARTIARTL', 'ITC', 'HINDUNILVR', 'LT', 'KOTAKBANK', 'AXISBANK', 'BAJFINANCE', 'MARUTI',
  'SUNPHARMA', 'TITAN', 'ASIANPAINT', 'HCLTECH', 'WIPRO', 'ULTRACEMCO', 'NTPC', 'ONGC', 'TATASTEEL', 'ADANIENT', 'NESTLEIND', 'POWERGRID', 'M&M',
]);

export interface TradingViewTarget {
  /** Symbol for the widget, or null when we have not confirmed that it works there. */
  embed: string | null;
  page: string;
  timing: string;
}
const code = (symbol: string, market: 'IN' | 'US') => (market === 'IN' ? symbol.replace(/[&-]/g, '_') : symbol.replace('-', '.'));

export function tradingViewTarget({ exchange, symbol }: { exchange: string; symbol: string }): TradingViewTarget {
  const ex = exchange.toUpperCase();
  const s = symbol.toUpperCase();
  const india = ex === 'NSE' || ex === 'BSE';
  const page = `https://www.tradingview.com/symbols/${ex}-${encodeURIComponent(code(s, india ? 'IN' : 'US'))}/`;
  if (india) return { embed: BSE_CHECKED.has(s) ? `BSE:${code(s, 'IN')}` : null, page, timing: 'These are BSE prices at the end of each day.' };
  return { embed: ex === 'NASDAQ' || ex === 'NYSE' ? `${ex}:${code(s, 'US')}` : null, page, timing: 'US prices are delayed.' };
}
