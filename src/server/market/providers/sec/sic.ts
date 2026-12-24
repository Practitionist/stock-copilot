import type { EntityType } from '../../../../generated/prisma/enums.ts';

/** Lender and insurer rules depend on this, so it uses the industry code the SEC assigns, never the name. */
export function entityTypeFromSic(sic: number): EntityType {
  if ((sic >= 6020 && sic <= 6036) || sic === 6081 || sic === 6082) return 'BANK';
  if (sic >= 6111 && sic <= 6163) return 'NBFC';
  if (sic >= 6311 && sic <= 6399) return 'INSURER';
  return 'GENERAL';
}

/**
 * [from, to, sector]. First match wins. The exceptions come first: single codes that the wide ranges below
 * would put in the wrong place, such as rubber footwear (Nike) inside rubber and plastics.
 */
const SECTORS: readonly (readonly [number, number, string | null])[] = [
  // Not a line of business: depositary receipts, foreign governments, companies with no operations.
  [8880, 8888, null], [9000, 9999, null],
  [2451, 2452, 'Construction and property'], // mobile and prefabricated homes
  [2771, 2771, 'Consumer goods'], [2750, 2789, 'Industrials'], // greeting cards; commercial printing and business forms
  [2833, 2836, 'Health care'], [2840, 2844, 'Consumer goods'], // medicines; soap and cosmetics
  [2950, 2952, 'Materials and mining'], // asphalt and roofing
  [3011, 3011, 'Automobiles'], [3021, 3021, 'Consumer goods'], // tyres; rubber footwear
  [3570, 3579, 'Technology'], [3630, 3639, 'Consumer goods'], [3651, 3651, 'Consumer goods'], [3652, 3652, 'Media and communications'], [3660, 3679, 'Technology'], // computers; appliances; home audio; recordings; electronics
  [3710, 3716, 'Automobiles'], [3751, 3751, 'Automobiles'], // cars and parts; motorcycles
  [3825, 3825, 'Technology'], [3826, 3826, 'Health care'], [3827, 3827, 'Technology'], [3841, 3851, 'Health care'], [3861, 3861, 'Technology'], // test gear; laboratory instruments; optics; medical devices; imaging
  [3873, 3873, 'Consumer goods'], [3900, 3999, 'Consumer goods'], // watches; jewellery, toys and sports goods
  [4600, 4619, 'Energy'], [4950, 4959, 'Services'], // pipelines; waste collection
  [5047, 5047, 'Health care'], [5122, 5122, 'Health care'], [5170, 5172, 'Energy'], // medical, medicine and fuel wholesalers
  [5500, 5599, 'Automobiles'], [5810, 5813, 'Services'], // car dealers and parts shops; restaurants
  [6324, 6324, 'Health care'], // hospital and medical plans. Still treated as an insurer by the ratio rules above
  [6500, 6599, 'Construction and property'], [6792, 6792, 'Energy'], [6794, 6794, 'Services'], [6795, 6795, 'Materials and mining'], [6798, 6798, 'Construction and property'], // property; oil, patent and mineral royalties; REITs
  [7310, 7319, 'Media and communications'], [7370, 7379, 'Technology'], [7500, 7519, 'Transport'], [7800, 7841, 'Media and communications'], // advertising; software; vehicle rental; film and video
  [8000, 8099, 'Health care'], [8731, 8731, 'Health care'],

  [100, 999, 'Agriculture'], [1000, 1299, 'Materials and mining'], [1300, 1389, 'Energy'], [1400, 1499, 'Materials and mining'], [1500, 1799, 'Construction and property'],
  [2000, 2199, 'Food, drink and tobacco'], [2200, 2399, 'Consumer goods'], [2400, 2499, 'Materials and mining'], [2500, 2599, 'Consumer goods'], [2600, 2699, 'Materials and mining'],
  [2700, 2799, 'Media and communications'], [2800, 2899, 'Materials and mining'], [2900, 2999, 'Energy'], [3000, 3099, 'Materials and mining'], [3100, 3199, 'Consumer goods'], [3200, 3399, 'Materials and mining'],
  [3400, 3899, 'Industrials'], [4000, 4799, 'Transport'], [4800, 4899, 'Media and communications'], [4900, 4999, 'Utilities'], [5000, 5199, 'Wholesale'], [5200, 5999, 'Retail'],
  [6000, 6799, 'Financials'], [7000, 8999, 'Services'],
];
export const sectorFromSic = (sic: number): string | null => SECTORS.find(([from, to]) => sic >= from && sic <= to)?.[2] ?? null;
