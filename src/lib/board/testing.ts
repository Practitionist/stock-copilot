import type { BoardCompany } from '../../contracts/board.ts';

/** Made-up companies for tests: two currencies, a bank and a company without accounts. */
const company = (id: string, short: string, over: Partial<BoardCompany> = {}): BoardCompany => ({ id, exchange: id.split(':')[0], symbol: id.split(':')[1], name: `${short} Limited`, short, country: 'IN', currency: 'INR', entityType: 'GENERAL', sector: 'Technology', coverage: true, accountsCurrency: 'INR', ...over });
export const ALPHA = company('NSE:ALPHA', 'Alpha');
export const BETA = company('NSE:BETA', 'Beta');
export const DOLLAR = company('NSE:DOLLAR', 'Dollar Tech', { accountsCurrency: 'USD' });
export const BANK = company('NSE:BANK', 'Example Bank', { entityType: 'BANK' });
export const EMPTY = company('NSE:EMPTY', 'Empty Mills', { coverage: false, accountsCurrency: null });
export const COMPANIES = new Map([ALPHA, BETA, DOLLAR, BANK, EMPTY].map((c) => [c.id, c]));
