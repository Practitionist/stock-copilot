import { formatNumber } from './format.ts';

/** "1 memo", "2 memos", "1,200 companies". The one place that picks between singular and plural. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${formatNumber(n, 0)} ${n === 1 ? one : many}`;
/** "1 of 14 holdings has", "3 of 14 holdings have": the verb follows the part, the noun follows the whole. */
export const partOf = (part: number, whole: number, one: string, many = `${one}s`): string => `${formatNumber(part, 0)} of ${plural(whole, one, many)} ${part === 1 || whole === 1 ? 'has' : 'have'}`;
