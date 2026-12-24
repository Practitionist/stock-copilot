/** Ends a sentence with one full stop, even when it ends in "Inc." or already has one. */
export const endSentence = (text: string): string => (/[.!?…]["”’)]?$/.test(text.trimEnd()) ? text.trimEnd() : `${text.trimEnd()}.`);

export type QuotePart = { kind: 'text'; text: string } | { kind: 'row'; cells: string[] };
/**
 * Splits a stored filing passage into prose and table rows for display. Rows are stored with " | " between cells.
 * Display only: the stored quote is what gets checked against the filing, and it is never rewritten.
 */
export function quoteParts(quote: string): QuotePart[] {
  return quote.split('\n').flatMap((line): QuotePart[] => {
    const text = line.trim();
    if (!text) return [];
    if (!/\s\|\s/.test(text)) return [{ kind: 'text', text }];
    const cells = text.split(/\s*\|\s*/).filter(Boolean);
    return cells.length > 1 ? [{ kind: 'row', cells }] : [{ kind: 'text', text: cells.join('') }];
  });
}
/** The same for places that can only hold plain text: "Term debt: 78,114, 90,678". */
export const readableQuote = (quote: string): string => quoteParts(quote).map((p) => (p.kind === 'text' ? p.text : rowText(p.cells))).join(' ');
/** A row that starts with words is a label and its values. A row of values only is a heading row. */
export const rowText = ([first, ...rest]: readonly string[]): string => endSentence(/\p{L}{2}/u.test(first) && !/\d{4}/.test(first) ? `${first}: ${rest.join('; ')}` : [first, ...rest].join('; '));
/** Answer text can quote a table row. It is left alone unless it does. */
export const readableText = (text: string): string => (/\s\|\s/.test(text) ? readableQuote(text) : text);
