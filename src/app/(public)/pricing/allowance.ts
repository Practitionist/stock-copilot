/** What a plan's numbers mean in practice. Pure; every input is a figure from the plan in the database. */
const DAYS_IN_MONTH = 30;

export function inPractice(perMonth: number): string {
  if (perMonth <= 0) return 'None';
  const perDay = perMonth / DAYS_IN_MONTH;
  if (perDay >= 1) return `About ${Math.round(perDay)} a day`;
  const gap = Math.round(1 / perDay);
  return gap <= 1 ? 'About 1 a day' : `About 1 every ${gap} days`;
}

/** Squares for a dot picture. Above 100 each square stands for more than one, and the caption says how many. */
export function squares(count: number): { filled: number; each: number } {
  const each = Math.max(1, Math.ceil(count / 100));
  return { filled: Math.ceil(count / each), each };
}

/** What a year's price saves against twelve monthly payments; nothing when it saves nothing. */
export const yearlySaving = (monthlyMinor: number | undefined, yearlyMinor: number): number => (monthlyMinor ? Math.max(0, monthlyMinor * 12 - yearlyMinor) : 0);
