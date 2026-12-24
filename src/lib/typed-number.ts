/** Reads a number as people type it ("1,00,000", "−3", ".5"). Null for anything else: we ask again instead of guessing. */
export const parseTyped = (typed: string): number | null => {
  const text = typed.replace(/[,\s]/g, '').replace(/^\u2212/, '-');
  return /^-?(?:\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : null;
};
/** Moves the decimal point on the written digits, so scaling never adds or loses a digit the way multiplying floats does. */
export function shiftDecimal(value: number, places: number): number {
  const [digits, exponent = '0'] = String(value).split('e');
  return Number(`${digits}e${Number(exponent) + places}`);
}
/** Plain digits for an input box: never "1e-7". */
export const plainDigits = (value: number): string => value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });
