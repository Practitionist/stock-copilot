/** Two letters for the country, nine letters or digits, and a check digit. */
const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;
export const looksLikeIsin = (text: string): boolean => ISIN.test(text.trim().toUpperCase());

/**
 * Why a search by ISIN found nothing, or null when the text is not one. A US ISIN is built around a CUSIP number, which
 * needs a paid licence to publish, and the SEC's free list does not have it, so we hold none.
 */
export function isinNote(text: string): string | null {
  if (!looksLikeIsin(text)) return null;
  return text.trim().toUpperCase().startsWith('US')
    ? 'That is a US ISIN. We cannot look those up, because the numbers inside them need a paid licence. Search by the company’s name or symbol instead.'
    : 'We do not have a company with that ISIN. Search by the company’s name or symbol instead.';
}
