/**
 * The companies this repository knows by itself, typed by hand: name, symbol, exchange, and for US companies their
 * public SEC number, which their figures are fetched by. Enough to run, test and demonstrate the app. A full list comes
 * from INSTRUMENT_LIST_SOURCE (company-list.ts) and is never committed, because exchange lists have their own terms.
 */
type Row = readonly [name: string, symbol: string, exchange: 'NSE' | 'NASDAQ' | 'NYSE', cik?: string];

/** Figures for these are recorded in tests/fixtures/sec. The Indian ones are matched to the SEC in providers/sec/india.ts. */
const RECORDED: readonly Row[] = [
  ['Infosys Limited', 'INFY', 'NSE'], ['Wipro Limited', 'WIPRO', 'NSE'], ["Dr. Reddy's Laboratories Limited", 'DRREDDY', 'NSE'], ['HDFC Bank Limited', 'HDFCBANK', 'NSE'],
  ['Apple Inc.', 'AAPL', 'NASDAQ', '0000320193'], ['Microsoft Corp', 'MSFT', 'NASDAQ', '0000789019'], ['NVIDIA Corp', 'NVDA', 'NASDAQ', '0001045810'], ['Alphabet Inc.', 'GOOGL', 'NASDAQ', '0001652044'],
  ['Amazon.com, Inc.', 'AMZN', 'NASDAQ', '0001018724'], ['Costco Wholesale Corp', 'COST', 'NASDAQ', '0000909832'], ['Coca-Cola Co', 'KO', 'NYSE', '0000021344'], ['JPMorgan Chase & Co', 'JPM', 'NYSE', '0000019617'],
];
/** Large Indian companies people look for first. We have no figures for them yet. */
const LARGE_INDIAN: readonly Row[] = [
  ['Reliance Industries Limited', 'RELIANCE', 'NSE'], ['Tata Consultancy Services Limited', 'TCS', 'NSE'], ['ICICI Bank Limited', 'ICICIBANK', 'NSE'], ['State Bank of India', 'SBIN', 'NSE'], ['Bharti Airtel Limited', 'BHARTIARTL', 'NSE'],
  ['Hindustan Unilever Limited', 'HINDUNILVR', 'NSE'], ['ITC Limited', 'ITC', 'NSE'], ['Larsen & Toubro Limited', 'LT', 'NSE'], ['Bajaj Finance Limited', 'BAJFINANCE', 'NSE'], ['Kotak Mahindra Bank Limited', 'KOTAKBANK', 'NSE'],
  ['Axis Bank Limited', 'AXISBANK', 'NSE'], ['Mahindra & Mahindra Limited', 'M&M', 'NSE'], ['Maruti Suzuki India Limited', 'MARUTI', 'NSE'], ['Sun Pharmaceutical Industries Limited', 'SUNPHARMA', 'NSE'], ['HCL Technologies Limited', 'HCLTECH', 'NSE'],
  ['Titan Company Limited', 'TITAN', 'NSE'], ['Asian Paints Limited', 'ASIANPAINT', 'NSE'], ['UltraTech Cement Limited', 'ULTRACEMCO', 'NSE'], ['NTPC Limited', 'NTPC', 'NSE'], ['Oil and Natural Gas Corporation Limited', 'ONGC', 'NSE'],
  ['Power Grid Corporation of India Limited', 'POWERGRID', 'NSE'], ['Tata Steel Limited', 'TATASTEEL', 'NSE'], ['JSW Steel Limited', 'JSWSTEEL', 'NSE'], ['Coal India Limited', 'COALINDIA', 'NSE'], ['Nestle India Limited', 'NESTLEIND', 'NSE'],
  ['Adani Enterprises Limited', 'ADANIENT', 'NSE'], ['Hindustan Aeronautics Limited', 'HAL', 'NSE'], ['Avenue Supermarts Limited', 'DMART', 'NSE'], ['Eternal Limited', 'ETERNAL', 'NSE'], ['Bank of Baroda', 'BANKBARODA', 'NSE'],
];
/** The rest of the private sector banks below. */
const MORE_PRIVATE_BANKS: readonly Row[] = [
  ['IndusInd Bank Limited', 'INDUSINDBK', 'NSE'], ['IDFC FIRST Bank Limited', 'IDFCFIRSTB', 'NSE'], ['RBL Bank Limited', 'RBLBANK', 'NSE'], ['Federal Bank Limited', 'FEDERALBNK', 'NSE'], ['YES Bank Limited', 'YESBANK', 'NSE'], ['Bandhan Bank Limited', 'BANDHANBNK', 'NSE'],
  ['Karur Vysya Bank Limited', 'KARURVYSYA', 'NSE'], ['City Union Bank Limited', 'CUB', 'NSE'], ['South Indian Bank Limited', 'SOUTHBANK', 'NSE'], ['Karnataka Bank Limited', 'KTKBANK', 'NSE'], ['DCB Bank Limited', 'DCBBANK', 'NSE'], ['CSB Bank Limited', 'CSBBANK', 'NSE'],
  ['Dhanlaxmi Bank Limited', 'DHANBANK', 'NSE'], ['Tamilnad Mercantile Bank Limited', 'TMB', 'NSE'], ['Jammu & Kashmir Bank Limited', 'J&KBANK', 'NSE'], ['IDBI Bank Limited', 'IDBI', 'NSE'],
];
export const SMALL_LIST: readonly Row[] = [...RECORDED, ...LARGE_INDIAN, ...MORE_PRIVATE_BANKS];
/**
 * Every listed bank under "Private Sector Banks" in the Reserve Bank of India's list of banks, read on 25 December 2026
 * (rbi.org.in, Banks in India). Nainital Bank is on that list too, but its shares are not traded. Largest first where we hold figures.
 */
export const PRIVATE_SECTOR_BANKS: readonly string[] = ['HDFCBANK', 'ICICIBANK', 'AXISBANK', 'KOTAKBANK', ...MORE_PRIVATE_BANKS.map(([, symbol]) => symbol)].map((s) => `NSE:${s}`);
