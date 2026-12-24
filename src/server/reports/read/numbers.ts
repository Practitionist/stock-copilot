/** Reads printed figures. Strict on purpose: a token that is not certainly a number stays unread and is shown to the person. */
const WESTERN = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const INDIAN = /^\d{1,2}(?:,\d{2})*,\d{3}(?:\.\d+)?$/;
const PLAIN = /^\d+(?:\.\d+)?$|^\.\d+$/;
const DASH = /^[-–—−]{1,3}$/;
const NIL = /^nil$/i;

/** Footnote marks and currency signs stand beside figures and are not part of them. */
const bare = (text: string) => text.replace(/\s+/g, '').replace(/^(?:₹|rs\.?|inr|`)/i, '').replace(/[*#^†‡@$]+$/, '');

/** The printed text as a number. A dash means nil, as Indian statements use it. Null when it cannot be read with certainty. */
export function parseFigure(text: string): number | null {
  let t = bare(text);
  if (DASH.test(t) || NIL.test(t)) return 0;
  let sign = 1;
  const bracketed = /^\((.+)\)$/.exec(t);
  if (bracketed) { sign = -1; t = bare(bracketed[1]); }
  const minus = /^[-–−](.+)$/.exec(t) ?? /^([\d.,]+)[-−]$/.exec(t);
  if (minus) { if (bracketed) return null; sign = -1; t = minus[1]; }
  if (!WESTERN.test(t) && !INDIAN.test(t) && !PLAIN.test(t)) return null;
  const value = Number(t.replaceAll(',', ''));
  return Number.isSafeInteger(Math.trunc(value)) ? (value === 0 ? 0 : sign * value) : null;
}

/** Could stand in a column of figures, readable or not. */
export const isFigureLike = (text: string): boolean => { const t = bare(text); return DASH.test(t) || NIL.test(t) || /^[-–−(]*\d[\d,.]*\)?-?$/.test(t); };
export const isYear = (text: string): boolean => /^(?:19|20)\d\d$/.test(text.trim());
/** Certainly an amount: grouped, with decimals, in brackets, or four digits and more that are not a year. */
export const isAmount = (text: string): boolean => { const t = bare(text); return isFigureLike(t) && !isYear(t) && (/,\d{2,3}/.test(t) || /\.\d{2}\b/.test(t) || /^\(\d/.test(t) || /^\d{4,}$/.test(t)); };
